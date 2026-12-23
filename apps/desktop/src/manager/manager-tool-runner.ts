import {
  HARNESS_METHODS,
  isChatAgentId,
  QUESTION_OPTION_IDS,
  runResumable,
  type ManagedSessionStatus,
  type ManagerCallParams,
  type ManagerCallResult,
  type TodoLink,
  type Workflow
} from '@zomfy/protocol'
import { lastReplyForAgents, replyForAgents } from '@/lib/reply-text'
import {
  harnessRequest
} from '@/daemon-connection'
import { sendPrompt } from '@/app/thread-actions'
import {
  allProjects,
  allFolders,
  getState
} from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { sharedHostId } from '@/daemon/host-ids'
import { getThread, getThreads, getTranscript, projectOfThread, placeOfThread, answerPermission, createSession, ensureSessionLoaded, type ThreadRecord, type ThreadItem } from '@/features/threads'
import { addTodo, getInbox } from '@/stores/inbox-store'
import { mainLocationOf } from '@/stores/project-catalog-store'
import { upsertWorkflowRun } from '@/stores/workflow-runs-store'
import { confirmWorkflowStart } from '@/components/workflows/WorkflowStartConfirm'
import { validateWorkflow } from '@/components/workflows/workflow-model'
import { copyOfWorkflow, workflowFromSpec } from './workflow-tools'
import { WITHHELD, isRunStatusFilter, pickRuns, runDetail, runListEntry, runMentionOf, workflowMentionOf } from './workflow-run-views'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { questionsToAnswer } from '@/components/native-chat/agent-questions'
import { clamp, clip, optString, reqString, reqStringArray, ToolError } from './tool-args'
import { hostConnected, listHosts, listProjects, listSessions, pendingApprovalsOf, sessionSummary, statusOf } from './session-listing'
import { addProjectTool, createProjectTool } from './project-tools'

// Runs the manager agent's tool calls in this window, which is linked to every host. Status is
// the hosts' (broadcast into the session store); this file only reads it and presents it, and a
// host out of contact reads as `unverifiable`, never as finished or dead.

/** Turns a manager started here, so wait_for_session waits for that turn rather than a stale idle. */
const managerTurns = new Map<string, Promise<boolean>>()

export async function runManagerTool(params: ManagerCallParams): Promise<ManagerCallResult> {
  try {
    return { result: await dispatch(params) }
  } catch (error) {
    return { result: error instanceof Error ? error.message : String(error), isError: true }
  }
}

function dispatch({ tool, args, callerSessionId }: ManagerCallParams): Promise<unknown> | unknown {
  switch (tool) {
    case 'list_hosts':
      return listHosts()
    case 'list_projects':
      return listProjects(optString(args, 'hostId'))
    case 'list_sessions':
      return listSessions(args, callerSessionId)
    case 'read_session':
      return readSession(reqString(args, 'sessionId'), clamp(args.limit, 20, 1, 100))
    case 'send_prompt':
      return promptSession(reqString(args, 'sessionId'), reqString(args, 'text'), callerSessionId)
    case 'create_session':
      return startSession(reqString(args, 'folderId'), optString(args, 'agent'), optString(args, 'prompt'), callerSessionId)
    case 'create_worktree':
      return startWorktree(args, callerSessionId)
    case 'move_chat':
      return moveChat(args, callerSessionId)
    case 'relocate_project':
      return relocateProject(reqString(args, 'projectId'), reqString(args, 'path'))
    case 'add_project':
      return addProjectTool(args)
    case 'create_project':
      return createProjectTool(args)
    case 'wait_for_session':
      return waitForSessions(reqStringArray(args, 'sessionIds'), clamp(args.timeoutSeconds, 300, 1, 1800), callerSessionId, args.all === true)
    case 'list_approvals':
      return listApprovals(optString(args, 'sessionId'))
    case 'answer_approval':
      return answerApproval(reqString(args, 'requestId'), reqString(args, 'optionId'))
    case 'forward_to_person':
      return forward(reqString(args, 'text'), optString(args, 'sessionId'), optString(args, 'folderId'), callerSessionId)
    case 'list_todos':
      return getInbox().todos.filter((t) => args.includeDone === true || !t.done)
    case 'ask_requester':
      return askRequester(callerSessionId, reqString(args, 'question'))
    case 'list_workflows':
      return listWorkflows(callerSessionId, optString(args, 'projectId'), args.includeGraph === true)
    case 'save_workflow':
      return saveWorkflow(callerSessionId, args)
    case 'copy_workflow':
      return copyWorkflow(callerSessionId, reqString(args, 'projectId'), reqString(args, 'workflowId'), optString(args, 'name'))
    case 'run_workflow':
      return runWorkflow(callerSessionId, reqString(args, 'workflowId'), reqString(args, 'task'))
    case 'get_workflow_run':
      return getWorkflowRun(callerSessionId, reqString(args, 'runId'), args.full === true)
    case 'list_workflow_runs':
      return listWorkflowRuns(callerSessionId, args)
    case 'answer_workflow_run':
      return actOnRun(callerSessionId, reqString(args, 'runId'), 'answer', reqString(args, 'text'))
    case 'stop_workflow_run':
      return actOnRun(callerSessionId, reqString(args, 'runId'), 'stop')
    case 'resume_workflow_run':
      return actOnRun(callerSessionId, reqString(args, 'runId'), 'resume')
  }
}

/** The caller's project as workflows know it: the main member when the project spans hosts. */
function workflowProject(callerSessionId: string): { hostId: HostAddress; projectId: string } {
  const session = requireSession(callerSessionId)
  const project = projectOfThread(session)
  if (!project) throw new ToolError('This chat is not in a project, so it has no workflows.')
  return mainLocationOf(project)
}

/** The chat that started the caller's run answers first; what is the person's call goes to them through that run. */
async function askRequester(callerSessionId: string, question: string): Promise<unknown> {
  const session = requireSession(callerSessionId)
  const requester = await requesterOf(session)
  let forPerson = question
  // A chat holding local-only data asks the person directly: the starting chat runs on Claude.
  if (requester && !session.localOnly) {
    const reply = await harnessRequest(
      HARNESS_METHODS.sessionConsultLead,
      { leadSessionId: requester.id, from: `"${session.title}" (session ${session.id})`, question },
      placeOfThread(requester).hostId
    )
    if ('answer' in reply) return { answeredBy: 'starting chat', answer: reply.answer }
    forPerson = reply.escalate
  }
  const person = await harnessRequest(HARNESS_METHODS.workflowRunAskPerson, { sessionId: session.id, question: forPerson }, placeOfThread(session).hostId)
  if (person.answer !== null) return { answeredBy: 'person', answer: person.answer }
  return {
    answeredBy: null,
    question: forPerson,
    next: 'This is the person\'s call; ask them in your reply.'
  }
}

/** The Claude chat that started the workflow run `session` is a step of, if it was started from one. */
async function requesterOf(session: ThreadRecord): Promise<ThreadRecord | null> {
  const project = projectOfThread(session)
  if (!project) return null
  const runs = await harnessRequest(HARNESS_METHODS.workflowRunsList, { projectId: project.projectId }, project.hostId).catch(() => [])
  const run = runs.find((r) => (r.status === 'running' || r.status === 'waiting') && r.steps.some((s) => s.sessionIds.includes(session.id)))
  const origin = run?.originSessionId ? getThread(run.originSessionId) : undefined
  return origin && origin.id !== session.id && origin.agent === 'claude' && !origin.localOnly ? origin : null
}

/** A project by id, on whichever host has it. */
function projectById(projectId: string): { hostId: HostAddress; projectId: string; name: string } {
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_projects for ids.`)
  return { hostId: project.hostId, projectId: project.id, name: projectLabel(project) }
}

async function listWorkflows(callerSessionId: string, otherProjectId?: string, includeGraph = false): Promise<unknown> {
  const { hostId, projectId } = otherProjectId ? projectById(otherProjectId) : workflowProject(callerSessionId)
  const graph = (w: Workflow) =>
    includeGraph
      ? {
          nodes: w.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.label, config: n.config })),
          edges: w.edges.map((e) => ({ from: e.from, to: e.to, outcome: e.outcome }))
        }
      : {}
  const [workflows, runs] = await Promise.all([
    harnessRequest(HARNESS_METHODS.workflowsList, { projectId }, hostId),
    harnessRequest(HARNESS_METHODS.workflowRunsList, { projectId }, hostId)
  ])
  return {
    workflows: workflows.map((w) => ({
      workflowId: w.id,
      mention: workflowMentionOf(w),
      name: w.name,
      description: w.description ?? '',
      steps: w.nodes.filter((n) => n.kind !== 'start').map((n) => `${n.label} (${n.kind})`),
      ...graph(w)
    })),
    recentRuns: runs
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10)
      .map((r) => ({
        runId: r.id,
        mention: runMentionOf(r),
        workflow: r.workflow.name,
        status: r.status,
        currentStep: r.workflow.nodes.find((n) => n.id === r.currentNodeId)?.label ?? null,
        task: r.task.slice(0, 200)
      }))
  }
}

/** Saves `workflow` in its project once it would run; what keeps it from running comes back as the error. */
async function saveChecked(hostId: HostAddress, workflow: Workflow): Promise<unknown> {
  const agents = await harnessRequest(HARNESS_METHODS.workflowAgentsList, {}, hostId).catch(() => [])
  const issues = validateWorkflow(workflow, agents)
  const errors = issues.filter((i) => i.level === 'error').map((i) => i.message)
  if (errors.length > 0) throw new ToolError(`Not saved; fix these and call again:\n- ${errors.join('\n- ')}`)
  await harnessRequest(HARNESS_METHODS.workflowSave, { workflow }, hostId)
  return {
    workflowId: workflow.id,
    name: workflow.name,
    warnings: issues.filter((i) => i.level === 'warning').map((i) => i.message),
    next: 'Saved; it shows on the Workflows page, and run_workflow can start it.'
  }
}

async function saveWorkflow(callerSessionId: string, args: Record<string, unknown>): Promise<unknown> {
  const { hostId, projectId } = workflowProject(callerSessionId)
  const workflowId = optString(args, 'workflowId')
  const base = workflowId
    ? (await harnessRequest(HARNESS_METHODS.workflowsList, { projectId }, hostId)).find((w) => w.id === workflowId)
    : undefined
  if (workflowId && !base) throw new ToolError(`No workflow ${workflowId} in this project; list_workflows shows them.`)
  let workflow: Workflow
  try {
    workflow = workflowFromSpec(args, projectId, base)
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  return saveChecked(hostId, workflow)
}

async function copyWorkflow(callerSessionId: string, fromProjectId: string, workflowId: string, name?: string): Promise<unknown> {
  const from = projectById(fromProjectId)
  const source = (await harnessRequest(HARNESS_METHODS.workflowsList, { projectId: from.projectId }, from.hostId)).find((w) => w.id === workflowId)
  if (!source) throw new ToolError(`No workflow ${workflowId} in ${from.name}; list_workflows with its projectId shows them.`)
  const to = workflowProject(callerSessionId)
  const taken = (await harnessRequest(HARNESS_METHODS.workflowsList, { projectId: to.projectId }, to.hostId)).map((w) => w.name)
  return saveChecked(to.hostId, copyOfWorkflow(source, to.projectId, taken, name))
}

async function runWorkflow(callerSessionId: string, workflowId: string, task: string): Promise<unknown> {
  const { hostId, projectId } = workflowProject(callerSessionId)
  const caller = requireSession(callerSessionId)
  if (!(await confirmWorkflowStart(hostId, projectId, workflowId, task, 'lead'))) {
    throw new ToolError('The person did not start it: its loops have no round limit and they declined. Ask them, or pick another way.')
  }
  const run = await harnessRequest(
    HARNESS_METHODS.workflowRunStart,
    // The card goes in the caller's chat when that chat lives on the run's host.
    { projectId, workflowId, task, ...(placeOfThread(caller).hostId === hostId ? { originSessionId: caller.id } : {}) },
    hostId
  )
  upsertWorkflowRun(hostId, run)
  return { runId: run.id, mention: runMentionOf(run), workflow: run.workflow.name, status: run.status, folderId: run.folderId }
}

/** A run of the caller's project, fresh from its host. */
async function projectRun(callerSessionId: string, runId: string) {
  const { hostId, projectId } = workflowProject(callerSessionId)
  const run = (await harnessRequest(HARNESS_METHODS.workflowRunsList, { projectId }, hostId)).find((r) => r.id === runId)
  if (!run) throw new ToolError(`No run ${runId} in this project; list_workflow_runs shows its runs.`)
  return { hostId, run }
}

async function getWorkflowRun(callerSessionId: string, runId: string, full: boolean): Promise<unknown> {
  const { run } = await projectRun(callerSessionId, runId)
  const folderPath = allFolders().find((w) => w.id === run.folderId)?.path ?? null
  return runDetail(run, { full, folderPath: folderPath })
}

async function listWorkflowRuns(callerSessionId: string, args: Record<string, unknown>): Promise<unknown> {
  const { hostId, projectId } = workflowProject(callerSessionId)
  const status = args.status === undefined ? undefined : args.status
  if (status !== undefined && !isRunStatusFilter(status)) throw new ToolError('status is one of live, running, waiting, done, failed, stopped.')
  const runs = await harnessRequest(HARNESS_METHODS.workflowRunsList, { projectId }, hostId)
  for (const run of runs) upsertWorkflowRun(hostId, run)
  const picked = pickRuns(runs, { status, workflowId: optString(args, 'workflowId'), limit: typeof args.limit === 'number' ? args.limit : 20 })
  return { runs: picked.map((r) => runListEntry(r, callerSessionId)), total: runs.length }
}

/** Answers, stops or resumes a run of the caller's project, as the run's card does. */
async function actOnRun(callerSessionId: string, runId: string, action: 'answer' | 'stop' | 'resume', text = ''): Promise<unknown> {
  const { hostId, run } = await projectRun(callerSessionId, runId)
  const mention = runMentionOf(run)
  let next
  if (action === 'answer') {
    if (run.status !== 'waiting') throw new ToolError(`${mention} is ${run.status}, not waiting for an answer.`)
    next = await harnessRequest(HARNESS_METHODS.workflowRunAnswer, { runId, text }, hostId)
  } else if (action === 'stop') {
    if (run.status !== 'running' && run.status !== 'waiting') throw new ToolError(`${mention} is already ${run.status}.`)
    next = await harnessRequest(HARNESS_METHODS.workflowRunStop, { runId }, hostId)
  } else {
    if (!runResumable(run)) throw new ToolError(`${mention} cannot be resumed: it is ${run.status}${run.status === 'done' ? '' : ' at its start or end'}.`)
    next = await harnessRequest(HARNESS_METHODS.workflowRunResume, { runId }, hostId)
  }
  upsertWorkflowRun(hostId, next)
  return { runId, mention, status: next.status, currentStep: next.workflow.nodes.find((n) => n.id === next.currentNodeId)?.label ?? null }
}

// ── Reads ────────────────────────────────────────────────────────────────

function requireSession(sessionId: string): ThreadRecord {
  const session = getThread(sessionId)
  if (!session) throw new ToolError(`Unknown session ${sessionId}; use list_sessions for ids.`)
  return session
}

function requireReachable(session: ThreadRecord): void {
  if (!hostConnected(placeOfThread(session).hostId)) {
    throw new ToolError(`${placeOfThread(session).hostId} is out of contact, so this session is unverifiable (it may still be running). Try again later.`)
  }
}

async function readSession(sessionId: string, limit: number): Promise<unknown> {
  const session = requireSession(sessionId)
  if (session.localOnly) throw new ToolError(`That chat works with local-only data. ${WITHHELD}`)
  requireReachable(session)
  await ensureSessionLoaded(sessionId)
  const current = requireSession(sessionId)
  const items = getTranscript(current.id).slice(-limit)
  return {
    ...sessionSummary(current, ''),
    items: items.flatMap((item, index) => describeItem(item, replyForAgents(items, index)))
  }
}

function describeItem(item: ThreadItem, reply: string): unknown[] {
  switch (item.kind) {
    case 'user':
      return [{ user: clip(item.text, 2000) }]
    case 'agent':
      return reply.trim() ? [{ agent: clip(reply.trim(), 4000) }] : []
    case 'tool':
      return [{ tool: item.title, status: item.status }]
    case 'permission':
      return [{ approval: item.title, requestId: item.requestId, answered: item.chosen ?? null }]
    case 'notice':
      return [{ notice: item.text }]
    default:
      return []
  }
}

function listApprovals(sessionId?: string): unknown {
  return getThreads().filter((s) => !sessionId || s.id === sessionId)
    .flatMap((s) =>
      pendingApprovalsOf(getTranscript(s.id)).map((p) => ({
        requestId: p.requestId,
        sessionId: s.id,
        session: s.title,
        hostId: placeOfThread(s).hostId,
        title: p.title,
        input: p.input === undefined || p.input === null ? null : clip(JSON.stringify(p.input), 800),
        options: p.options.map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind }))
      }))
    )
}

// ── Actions ──────────────────────────────────────────────────────────────

async function promptSession(sessionId: string, text: string, callerSessionId: string): Promise<unknown> {
  if (sessionId === callerSessionId) throw new ToolError('That is your own session; prompt another one.')
  const session = requireSession(sessionId)
  requireReachable(session)
  if (session.status === 'working' || managerTurns.has(sessionId)) {
    throw new ToolError('That session is still working; call wait_for_session first.')
  }
  // Loaded first: a replay after the prompt would drop approvals the turn asks for.
  await ensureSessionLoaded(sessionId)
  const turn = sendPrompt(sessionId, text, [], true).finally(() => managerTurns.delete(sessionId))
  managerTurns.set(sessionId, turn)
  return { sent: true, sessionId, next: 'Call wait_for_session to get the result.' }
}

async function startSession(folderId: string, agent: string | undefined, prompt: string | undefined, parentId: string): Promise<unknown> {
  const folder = allFolders().find((w) => w.id === folderId)
  if (!folder) throw new ToolError(`Unknown folder ${folderId}; use list_projects for ids.`)
  if (!hostConnected(folder.hostId)) throw new ToolError(`${folder.hostId} is out of contact; cannot start a session there now.`)
  return { folderId, ...(await startSessionOn(folder.hostId, folderId, agent, prompt, parentId)) }
}

async function startWorktree(args: Record<string, unknown>, parentId: string): Promise<unknown> {
  const projectId = reqString(args, 'projectId')
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_projects for ids.`)
  if (project.kind !== 'git' && !project.repos?.length) {
    throw new ToolError('This is a folder project, which has no worktrees; use create_session in its primary workspace.')
  }
  const baseRef = optString(args, 'baseRef')
  const startIn = optString(args, 'startIn')
  const repos = Array.isArray(args.repos) ? args.repos.filter((r): r is string => typeof r === 'string' && !!r.trim()) : []
  const folder = await harnessRequest(
    HARNESS_METHODS.folderCreate,
    { projectId, name: reqString(args, 'name'), ...(baseRef ? { baseRef } : {}), ...(startIn ? { startIn } : {}), ...(repos.length ? { repos } : {}) },
    project.hostId
  )
  const started = await startSessionOn(project.hostId, folder.id, optString(args, 'agent'), optString(args, 'prompt'), parentId)
  return { folderId: folder.id, path: folder.path, branch: folder.branch, ...started }
}

/** Moves the calling chat; a new worktree is made first, on the chat's own host. */
async function relocateProject(projectId: string, path: string): Promise<unknown> {
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_projects for ids.`)
  if (!hostConnected(project.hostId)) throw new ToolError(`${project.hostId} is out of contact; try again once it is back.`)
  const { project: moved, waiting } = await harnessRequest(HARNESS_METHODS.projectRelocate, { projectId, path }, project.hostId)
  return {
    projectId: moved.id,
    path: moved.path,
    name: moved.displayName ?? moved.name,
    next:
      waiting > 0
        ? `Relocated. ${waiting} working chat(s) in its main checkout, this one included if it is there, move to the new folder when their turn ends.`
        : 'Relocated; its chats now run in the new folder.'
  }
}

async function moveChat(args: Record<string, unknown>, callerSessionId: string): Promise<unknown> {
  const session = requireSession(callerSessionId)
  requireReachable(session)
  const worktree = args.newWorktree
  let folderId = optString(args, 'folderId')
  const folder = optString(args, 'folder')
  if ([folderId, folder, worktree].filter((v) => v !== undefined).length !== 1) {
    throw new ToolError('Give exactly one of folderId, folder or newWorktree.')
  }
  if (worktree !== undefined) {
    if (typeof worktree !== 'object' || worktree === null) throw new ToolError('newWorktree must be { projectId, name }.')
    const fields = { ...worktree }
    const projectId = reqString(fields, 'projectId')
    const project = allProjects().find((p) => p.id === projectId)
    if (!project) throw new ToolError(`Unknown project ${projectId}; use list_projects for ids.`)
    if (project.hostId !== placeOfThread(session).hostId) throw new ToolError('A chat can only move to a workspace on its own host.')
    if (project.kind !== 'git') throw new ToolError("Folder projects have no worktrees; move to the project's workspace instead.")
    folderId = (await harnessRequest(HARNESS_METHODS.folderCreate, { projectId, name: reqString(fields, 'name') }, project.hostId)).id
  } else if (folderId) {
    const target = allFolders(getState()).find((w) => w.id === folderId)
    if (target && target.hostId !== placeOfThread(session).hostId) throw new ToolError('A chat can only move to a workspace on its own host.')
  }
  const result = await harnessRequest(
    HARNESS_METHODS.sessionMove,
    { sessionId: session.id, ...(folderId ? { folderId } : { folder }) },
    placeOfThread(session).hostId
  )
  return {
    folderId: result.folderId,
    moved: result.moved,
    next: result.moved ? 'Moved; your next turn runs there.' : 'The move happens when this turn ends and the chat continues there by itself. End your turn now.'
  }
}

/** For a workspace the store may not have heard about yet; the new chat sits under `parentId`, the chat that asked for it. */
async function startSessionOn(hostId: HostAddress, folderId: string, agent?: string, prompt?: string, parentId?: string): Promise<Record<string, unknown>> {
  if (agent !== undefined && !isChatAgentId(agent)) throw new ToolError(`Unknown agent ${agent}.`)
  const sessionId = await createSession(folderId, agent, { hostId, focus: false, ...(parentId ? { parentId } : {}) })
  if (prompt) await promptSession(sessionId, prompt, '')
  return { sessionId, hostId, prompted: Boolean(prompt) }
}

/** A session settles when it stops working (or, for a turn started here, when that turn ends). */
function settledStatus(sessionId: string): ManagedSessionStatus | 'gone' | null {
  const session = getThread(sessionId)
  if (!session) return 'gone'
  const status = statusOf(session)
  if (status === 'unverifiable' || status === 'needs-you') return status
  if (managerTurns.has(sessionId)) return null
  return status === 'working' ? null : status
}

/** Chats on this window's other hosts; the caller's own daemon waits on its own host's chats itself. */
async function waitForSessions(sessionIds: string[], timeoutSeconds: number, callerSessionId: string, all = false): Promise<unknown> {
  if (sessionIds.includes(callerSessionId)) throw new ToolError('You cannot wait on your own session.')
  for (const id of sessionIds) requireSession(id)
  const deadline = Date.now() + timeoutSeconds * 1000
  const done = () => (all ? sessionIds.every((id) => settledStatus(id) !== null) : sessionIds.some((id) => settledStatus(id) !== null))
  while (Date.now() < deadline && !done()) {
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  const report = await Promise.all(
    sessionIds.map(async (id) => {
      const status = settledStatus(id)
      const session = getThread(id)
      if (!session) return { sessionId: id, status: 'gone' }
      // Kept in case the chat goes while it loads: its last known transcript still answers.
      const known = getTranscript(id)
      if (status !== 'unverifiable') await ensureSessionLoaded(id).catch(() => undefined)
      const current = getThread(id) ?? session
      const items = getThread(id) ? getTranscript(id) : known
      const lastReply = lastReplyForAgents(items)
      const approvals = pendingApprovalsOf(items)
      return {
        sessionId: id,
        title: current.title,
        status: status ?? 'working',
        ...(lastReply !== null ? { lastReply: current.localOnly ? WITHHELD : clip(lastReply.trim(), 3000) } : {}),
        ...(approvals.length > 0 ? { waitingOn: approvals.map((a) => ({ requestId: a.requestId, title: a.title })) } : {})
      }
    })
  )
  const settled = all ? report.every((r) => r.status !== 'working') : report.some((r) => r.status !== 'working')
  return { timedOut: !settled, sessions: report, ...(settled ? {} : { next: 'Still working: wait again or read_session.' }) }
}

function answerApproval(requestId: string, optionId: string): unknown {
  for (const session of getThreads()) {
    const pending = pendingApprovalsOf(getTranscript(session.id)).find((p) => p.requestId === requestId)
    if (!pending) continue
    if (questionsToAnswer(pending).length > 0 && optionId !== QUESTION_OPTION_IDS.skip) {
      throw new ToolError('These are questions for the person, answered in its thread; forward_to_person, or skip them with optionId "reject".')
    }
    if (!pending.options.some((o) => o.optionId === optionId)) {
      throw new ToolError(`Not an option of that request: ${pending.options.map((o) => o.optionId).join(', ')}`)
    }
    if (!answerPermission(requestId, optionId)) throw new ToolError('That request is held by another window; answer it there.')
    return { answered: true, sessionId: session.id, optionId }
  }
  throw new ToolError(`No pending approval ${requestId}; use list_approvals.`)
}

async function forward(text: string, sessionId: string | undefined, folderId: string | undefined, callerSessionId: string): Promise<unknown> {
  const threads = getThreads()
  const target = sessionId ? threads.find((s) => s.id === sessionId) : undefined
  const folder = allFolders().find((w) => w.id === (folderId ?? (target && placeOfThread(target).folderId)))
  const hostId = (target && placeOfThread(target).hostId) ?? folder?.hostId
  const link: TodoLink | undefined = hostId
    ? { hostId: sharedHostId(hostId, getState().hosts), ...(folder ? { folderId: folder.id } : {}), ...(target ? { sessionId: target.id } : {}) }
    : undefined
  const caller = threads.find((s) => s.id === callerSessionId)
  const item = await addTodo(text, link, caller?.title ?? 'Agent')
  return { forwarded: true, todoId: item.id }
}

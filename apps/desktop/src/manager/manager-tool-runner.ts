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
import {
  answerPermission,
  createSession,
  ensureSessionLoaded,
  harnessRequest,
  sendPrompt
} from '@/daemon-connection'
import {
  allProjects,
  allWorkspaces,
  floatingWorkspaceId,
  getState,
  workspaceStatus,
  type HostId,
  type Session,
  type ThreadItem
} from '@/session-store'
import { addTodo, getInbox } from '@/stores/inbox-store'
import { catalogEntryOf, mainLocationOf } from '@/stores/project-catalog-store'
import { projectOfSession } from '@/lib/session-project'
import { upsertWorkflowRun } from '@/stores/workflow-runs-store'
import { confirmWorkflowStart } from '@/components/workflows/WorkflowStartConfirm'
import { validateWorkflow } from '@/components/workflows/workflow-model'
import { copyOfWorkflow, workflowFromSpec } from './workflow-tools'
import { WITHHELD, isRunStatusFilter, pickRuns, runDetail, runListEntry, runMentionOf, workflowMentionOf } from './workflow-run-views'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { questionsToAnswer } from '@/components/native-chat/agent-questions'

// Runs the manager agent's tool calls in this window, which is linked to every host. Status is
// the hosts' (broadcast into the session store); this file only reads it and presents it, and a
// host out of contact reads as `unverifiable`, never as finished or dead.

/** Turns a manager started here, so wait_for_session waits for that turn rather than a stale idle. */
const managerTurns = new Map<string, Promise<boolean>>()

class ToolError extends Error {}

export async function runManagerTool(params: ManagerCallParams): Promise<ManagerCallResult> {
  try {
    return { result: await dispatch(params) }
  } catch (error) {
    return { result: error instanceof Error ? error.message : String(error), isError: true }
  }
}

function dispatch({ tool, args, callerSessionId }: ManagerCallParams): Promise<unknown> | unknown {
  // An older daemon (another host not yet upgraded) still names the ask tool ask_lead.
  if ((tool as string) === 'ask_lead') return askRequester(callerSessionId, reqString(args, 'question'))
  switch (tool) {
    case 'list_hosts':
      return listHosts()
    case 'list_workspaces':
      return listWorkspaces(optString(args, 'hostId'))
    case 'list_sessions':
      return listSessions(args, callerSessionId)
    case 'read_session':
      return readSession(reqString(args, 'sessionId'), clamp(args.limit, 20, 1, 100))
    case 'send_prompt':
      return promptSession(reqString(args, 'sessionId'), reqString(args, 'text'), callerSessionId)
    case 'create_session':
      return startSession(reqString(args, 'workspaceId'), optString(args, 'agent'), optString(args, 'prompt'), callerSessionId)
    case 'create_workspace':
      return startWorkspace(args, callerSessionId)
    case 'move_chat':
      return moveChat(args, callerSessionId)
    case 'relocate_project':
      return relocateProject(reqString(args, 'projectId'), reqString(args, 'path'))
    case 'wait_for_session':
      return waitForSessions(reqStringArray(args, 'sessionIds'), clamp(args.timeoutSeconds, 300, 1, 1800), callerSessionId, args.all === true)
    case 'list_approvals':
      return listApprovals(optString(args, 'sessionId'))
    case 'answer_approval':
      return answerApproval(reqString(args, 'requestId'), reqString(args, 'optionId'))
    case 'forward_to_person':
      return forward(reqString(args, 'text'), optString(args, 'sessionId'), optString(args, 'workspaceId'), callerSessionId)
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
function workflowProject(callerSessionId: string): { hostId: HostId; projectId: string } {
  const session = requireSession(callerSessionId)
  const project = projectOfSession(session)
  if (!project) throw new ToolError('This chat is not in a project, so it has no workflows.')
  return mainLocationOf({ hostId: project.hostId, projectId: project.id })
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
      requester.hostId
    )
    if ('answer' in reply) return { answeredBy: 'starting chat', answer: reply.answer }
    forPerson = reply.escalate
  }
  const person = await harnessRequest(HARNESS_METHODS.workflowRunAskPerson, { sessionId: session.id, question: forPerson }, session.hostId)
  if (person.answer !== null) return { answeredBy: 'person', answer: person.answer }
  return {
    answeredBy: null,
    question: forPerson,
    next: 'This is the person\'s call; ask them in your reply.'
  }
}

/** The Claude chat that started the workflow run `session` is a step of, if it was started from one. */
async function requesterOf(session: Session): Promise<Session | null> {
  const project = projectOfSession(session)
  if (!project) return null
  const runs = await harnessRequest(HARNESS_METHODS.workflowRunsList, { projectId: project.id }, session.hostId).catch(() => [])
  const run = runs.find((r) => (r.status === 'running' || r.status === 'waiting') && r.steps.some((s) => s.sessionIds.includes(session.id)))
  const origin = run?.originSessionId ? getState().sessions.find((s) => s.id === run.originSessionId) : undefined
  return origin && origin.id !== session.id && (origin.agent ?? 'claude') === 'claude' && !origin.localOnly ? origin : null
}

/** A project by id, on whichever host has it. */
function projectById(projectId: string): { hostId: HostId; projectId: string; name: string } {
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_workspaces for ids.`)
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
async function saveChecked(hostId: HostId, workflow: Workflow): Promise<unknown> {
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
    { projectId, workflowId, task, ...(caller.hostId === hostId ? { originSessionId: caller.id } : {}) },
    hostId
  )
  upsertWorkflowRun(hostId, run)
  return { runId: run.id, mention: runMentionOf(run), workflow: run.workflow.name, status: run.status, workspace: run.workspaceId }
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
  const workspacePath = allWorkspaces().find((w) => w.id === run.workspaceId)?.path ?? null
  return runDetail(run, { full, workspacePath })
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

function hostConnected(hostId: HostId): boolean {
  return getState().hosts[hostId]?.connection.kind === 'connected'
}

function statusOf(session: Session): ManagedSessionStatus {
  return hostConnected(session.hostId) ? session.status : 'unverifiable'
}

function listHosts(): unknown {
  return Object.values(getState().hosts).map((h) => ({
    hostId: h.id,
    label: h.label,
    connection: h.connection.kind,
    ...(h.connection.kind === 'offline'
      ? { reason: h.connection.reason, daemon: h.connection.daemon ?? 'unverifiable' }
      : {})
  }))
}

function listWorkspaces(hostId?: string): unknown {
  const state = getState()
  const workspaces = allWorkspaces().filter((w) => !hostId || w.hostId === hostId)
  const floating = floatingWorkspaceId()
  const describe = (w: (typeof workspaces)[number]) => {
    const sessions = state.sessions.filter((s) => s.workspaceId === w.id)
    return {
      workspaceId: w.id,
      name: w.displayName ?? w.name,
      path: w.path,
      branch: w.branch,
      isPrimary: w.isPrimary,
      // A thread's folder of repositories: each one's place, and whether it is a worktree, checkout or read-only link.
      ...(w.layout ? { layout: { root: w.layout.root, repos: w.layout.repos.map((r) => ({ repo: r.path, folder: r.folder, mode: r.mode, branch: r.branch })) } } : {}),
      sessions: sessions.length,
      status: hostConnected(w.hostId) ? workspaceStatus(sessions) : 'unverifiable'
    }
  }
  return {
    projects: allProjects()
      .filter((p) => !hostId || p.hostId === hostId)
      .map((p) => ({
        projectId: p.id,
        hostId: p.hostId,
        name: projectLabel(p),
        kind: p.kind,
        path: p.path,
        ...(p.repos?.length ? { repos: ['.', ...p.repos.map((r) => r.path)], startRepo: p.startRepo ?? '.' } : {}),
        // The same project on other hosts (Add Workspace on Another Host); its workspaces are this project's too.
        linkedWith: catalogEntryOf({ hostId: p.hostId, projectId: p.id })
          .locations.filter((m) => m.hostId !== p.hostId || m.projectId !== p.id),
        workspaces: workspaces.filter((w) => w.projectId === p.id && w.hostId === p.hostId).map(describe)
      })),
    floatingWorkspace: workspaces.filter((w) => w.id === floating).map(describe)[0] ?? null
  }
}

function sessionSummary(s: Session, callerSessionId: string): Record<string, unknown> {
  const state = getState()
  const workspace = allWorkspaces().find((w) => w.id === s.workspaceId)
  const project = allProjects().find((p) => p.id === workspace?.projectId)
  return {
    sessionId: s.id,
    title: s.title,
    agent: s.agent ?? 'claude',
    ...(s.role ? { role: s.role } : {}),
    hostId: s.hostId,
    workspaceId: s.workspaceId,
    workspace: workspace ? (workspace.displayName ?? workspace.name) : null,
    project: project ? projectLabel(project) : null,
    status: statusOf(s),
    ...(s.turnStartedAt ? { workingForSeconds: Math.round((Date.now() - s.turnStartedAt) / 1000) } : {}),
    unseenResult: Boolean(state.unread[s.id]),
    pendingApprovals: pendingApprovalsOf(s).length,
    ...(s.id === callerSessionId ? { isYou: true } : {})
  }
}

function listSessions(args: Record<string, unknown>, callerSessionId: string): unknown {
  const hostId = optString(args, 'hostId')
  const workspaceId = optString(args, 'workspaceId')
  const status = optString(args, 'status')
  return getState()
    .sessions.filter((s) => (!hostId || s.hostId === hostId) && (!workspaceId || s.workspaceId === workspaceId))
    .filter((s) => !status || statusOf(s) === status)
    .map((s) => sessionSummary(s, callerSessionId))
}

function requireSession(sessionId: string): Session {
  const session = getState().sessions.find((s) => s.id === sessionId)
  if (!session) throw new ToolError(`Unknown session ${sessionId}; use list_sessions for ids.`)
  return session
}

function requireReachable(session: Session): void {
  if (!hostConnected(session.hostId)) {
    throw new ToolError(`${session.hostId} is out of contact, so this session is unverifiable (it may still be running). Try again later.`)
  }
}

async function readSession(sessionId: string, limit: number): Promise<unknown> {
  const session = requireSession(sessionId)
  if (session.localOnly) throw new ToolError(`That chat works with local-only data. ${WITHHELD}`)
  requireReachable(session)
  await ensureSessionLoaded(sessionId)
  const current = requireSession(sessionId)
  return {
    ...sessionSummary(current, ''),
    items: current.items.slice(-limit).flatMap(describeItem)
  }
}

function describeItem(item: ThreadItem): unknown[] {
  switch (item.kind) {
    case 'user':
      return [{ user: clip(item.text, 2000) }]
    case 'agent':
      return item.text.trim() ? [{ agent: clip(item.text.trim(), 4000) }] : []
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

function pendingApprovalsOf(session: Session): Extract<ThreadItem, { kind: 'permission' }>[] {
  return session.items.filter((i): i is Extract<ThreadItem, { kind: 'permission' }> => i.kind === 'permission' && !i.chosen)
}

function listApprovals(sessionId?: string): unknown {
  return getState()
    .sessions.filter((s) => !sessionId || s.id === sessionId)
    .flatMap((s) =>
      pendingApprovalsOf(s).map((p) => ({
        requestId: p.requestId,
        sessionId: s.id,
        session: s.title,
        hostId: s.hostId,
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
  const turn = sendPrompt(sessionId, text).finally(() => managerTurns.delete(sessionId))
  managerTurns.set(sessionId, turn)
  return { sent: true, sessionId, next: 'Call wait_for_session to get the result.' }
}

async function startSession(workspaceId: string, agent: string | undefined, prompt: string | undefined, parentId: string): Promise<unknown> {
  const workspace = allWorkspaces().find((w) => w.id === workspaceId)
  if (!workspace) throw new ToolError(`Unknown workspace ${workspaceId}; use list_workspaces for ids.`)
  if (!hostConnected(workspace.hostId)) throw new ToolError(`${workspace.hostId} is out of contact; cannot start a session there now.`)
  return { workspaceId, ...(await startSessionOn(workspace.hostId, workspaceId, agent, prompt, parentId)) }
}

async function startWorkspace(args: Record<string, unknown>, parentId: string): Promise<unknown> {
  const projectId = reqString(args, 'projectId')
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_workspaces for ids.`)
  if (project.kind !== 'git' && !project.repos?.length) {
    throw new ToolError('This is a folder project, which has no worktrees; use create_session in its primary workspace.')
  }
  const baseRef = optString(args, 'baseRef')
  const startIn = optString(args, 'startIn')
  const repos = Array.isArray(args.repos) ? args.repos.filter((r): r is string => typeof r === 'string' && !!r.trim()) : []
  const workspace = await harnessRequest(
    HARNESS_METHODS.workspaceCreate,
    { projectId, name: reqString(args, 'name'), ...(baseRef ? { baseRef } : {}), ...(startIn ? { startIn } : {}), ...(repos.length ? { repos } : {}) },
    project.hostId
  )
  const started = await startSessionOn(project.hostId, workspace.id, optString(args, 'agent'), optString(args, 'prompt'), parentId)
  return { workspaceId: workspace.id, path: workspace.path, branch: workspace.branch, ...started }
}

/** Moves the calling chat; a new worktree is made first, on the chat's own host. */
async function relocateProject(projectId: string, path: string): Promise<unknown> {
  const project = allProjects().find((p) => p.id === projectId)
  if (!project) throw new ToolError(`Unknown project ${projectId}; use list_workspaces for ids.`)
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
  let workspaceId = optString(args, 'workspaceId')
  const folder = optString(args, 'folder')
  if ([workspaceId, folder, worktree].filter((v) => v !== undefined).length !== 1) {
    throw new ToolError('Give exactly one of workspaceId, folder or newWorktree.')
  }
  if (worktree !== undefined) {
    if (typeof worktree !== 'object' || worktree === null) throw new ToolError('newWorktree must be { projectId, name }.')
    const fields = { ...worktree }
    const projectId = reqString(fields, 'projectId')
    const project = allProjects().find((p) => p.id === projectId)
    if (!project) throw new ToolError(`Unknown project ${projectId}; use list_workspaces for ids.`)
    if (project.hostId !== session.hostId) throw new ToolError('A chat can only move to a workspace on its own host.')
    if (project.kind !== 'git') throw new ToolError("Folder projects have no worktrees; move to the project's workspace instead.")
    workspaceId = (await harnessRequest(HARNESS_METHODS.workspaceCreate, { projectId, name: reqString(fields, 'name') }, project.hostId)).id
  } else if (workspaceId) {
    const target = allWorkspaces(getState()).find((w) => w.id === workspaceId)
    if (target && target.hostId !== session.hostId) throw new ToolError('A chat can only move to a workspace on its own host.')
  }
  const result = await harnessRequest(
    HARNESS_METHODS.sessionMove,
    { sessionId: session.id, ...(workspaceId ? { workspaceId } : { folder }) },
    session.hostId
  )
  return {
    workspaceId: result.workspaceId,
    moved: result.moved,
    next: result.moved ? 'Moved; your next turn runs there.' : 'The move happens when this turn ends and the chat continues there by itself. End your turn now.'
  }
}

/** For a workspace the store may not have heard about yet; the new chat sits under `parentId`, the chat that asked for it. */
async function startSessionOn(hostId: HostId, workspaceId: string, agent?: string, prompt?: string, parentId?: string): Promise<Record<string, unknown>> {
  if (agent !== undefined && !isChatAgentId(agent)) throw new ToolError(`Unknown agent ${agent}.`)
  const sessionId = await createSession(workspaceId, agent, { hostId, focus: false, ...(parentId ? { parentId } : {}) })
  if (prompt) await promptSession(sessionId, prompt, '')
  return { sessionId, hostId, prompted: Boolean(prompt) }
}

/** A session settles when it stops working (or, for a turn started here, when that turn ends). */
function settledStatus(sessionId: string): ManagedSessionStatus | 'gone' | null {
  const session = getState().sessions.find((s) => s.id === sessionId)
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
      const session = getState().sessions.find((s) => s.id === id)
      if (!session) return { sessionId: id, status: 'gone' }
      if (status !== 'unverifiable') await ensureSessionLoaded(id).catch(() => undefined)
      const current = getState().sessions.find((s) => s.id === id) ?? session
      const lastReply = current.items.findLast((i) => i.kind === 'agent')
      const approvals = pendingApprovalsOf(current)
      return {
        sessionId: id,
        title: current.title,
        status: status ?? 'working',
        ...(lastReply?.kind === 'agent' ? { lastReply: current.localOnly ? WITHHELD : clip(lastReply.text.trim(), 3000) } : {}),
        ...(approvals.length > 0 ? { waitingOn: approvals.map((a) => ({ requestId: a.requestId, title: a.title })) } : {})
      }
    })
  )
  const settled = all ? report.every((r) => r.status !== 'working') : report.some((r) => r.status !== 'working')
  return { timedOut: !settled, sessions: report, ...(settled ? {} : { next: 'Still working: wait again or read_session.' }) }
}

function answerApproval(requestId: string, optionId: string): unknown {
  for (const session of getState().sessions) {
    const pending = pendingApprovalsOf(session).find((p) => p.requestId === requestId)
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

async function forward(text: string, sessionId: string | undefined, workspaceId: string | undefined, callerSessionId: string): Promise<unknown> {
  const state = getState()
  const target = sessionId ? state.sessions.find((s) => s.id === sessionId) : undefined
  const workspace = allWorkspaces().find((w) => w.id === (workspaceId ?? target?.workspaceId))
  const hostId = target?.hostId ?? workspace?.hostId
  const link: TodoLink | undefined = hostId
    ? { hostId, ...(workspace ? { workspaceId: workspace.id } : {}), ...(target ? { sessionId: target.id } : {}) }
    : undefined
  const caller = state.sessions.find((s) => s.id === callerSessionId)
  const item = await addTodo(text, link, caller?.title ?? 'Agent')
  return { forwarded: true, todoId: item.id }
}

// ── Argument checks ──────────────────────────────────────────────────────

function optString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function reqString(args: Record<string, unknown>, key: string): string {
  const value = optString(args, key)
  if (!value) throw new ToolError(`${key} is required`)
  return value
}

function reqStringArray(args: Record<string, unknown>, key: string): string[] {
  const value = args[key]
  const list = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : typeof value === 'string' ? [value] : []
  if (list.length === 0) throw new ToolError(`${key} needs at least one id`)
  return list
}

function clamp(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}… (${text.length - max} more chars)` : text
}

import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import './browser-globals'
import { startFakeDaemon } from './fake-daemon'
import { normalise, readHook } from './normalise'
import {
  AUTOMATION_NOTIFICATIONS,
  BOT_NOTIFICATIONS,
  CHAT_AGENT_NOTIFICATIONS,
  CHAT_META,
  HARNESS_METHODS,
  HARNESS_NOTIFICATIONS,
  NEW_CHAT_TITLE,
  PERMISSION_ASK_META,
  MANAGER_METHODS,
  TURN_RECOVERY_META,
  PERMISSION_ASK_NOTIFICATIONS,
  PROJECT_CATALOG_NOTIFICATIONS,
  PROMPT_NOT_SENT_REPLY_META,
  REMOTE_DEVICE_NOTIFICATIONS,
  SESSION_REPLAY_META,
  SETTINGS_NOTIFICATIONS,
  TODO_NOTIFICATIONS,
  WORKFLOW_NOTIFICATIONS,
  type HarnessState,
  type SessionInfo,
  type TerminalInfo,
  type WorkflowRun
} from '@zomfy/protocol'

// Desktop baseline, suites 1 and 2 (docs/refactor/baseline.md): a scripted daemon's notifications
// and replies go through the real path — daemon-connection's handler chain into session-store,
// chat-store, the tab layout and the other stores — and the stores' state, the requests the window
// made, and what the selectors the UI reads return are snapshotted after each step. It pins what
// the code does today, right or wrong; a refactor step must leave every snapshot as it is.
// desktop-baseline.test.ts runs this file in a process of its own: other test files replace
// session-store and daemon-connection with module mocks, which would leak into this one.

if (!process.env.ZOMFY_BASELINE) throw new Error('Run through tests/desktop-baseline.test.ts')

const T0 = Date.UTC(2026, 0, 1, 9, 0, 0)
let now = T0
const at = (ms: number) => {
  now = T0 + ms
  setSystemTime(new Date(now))
}
at(0)

const daemon = startFakeDaemon()
process.env.VITE_HARNESS_DAEMON = daemon.info

// As main.tsx does before any host connects.
;(await import('../../src/app/thread-events')).startThreadEvents()
;(await import('../../src/app/host-events')).startHostEvents()
;(await import('../../src/manager/manager-calls')).startManagerCalls()
;(await import('../../src/app/chat-usage-events')).startChatUsageEvents()
const dc = await import('../../src/daemon-connection')
const actions = await import('../../src/app/thread-actions')
const ss = await import('../../src/session-store')
const front = await import('../../src/lib/front-tab')
const { getStartTabs } = await import('../../src/stores/start-tab-store')
const nav = await import('../../src/app/thread-navigation')
// Threads and transcripts are read through the threads feature's API, so these snapshots stay the
// same while the state moves out of session-store (docs/refactor/plan/threads-store.md, L3b).
const { answerPermission, ensureSessionLoaded, getThreads, getTranscript, isTranscriptLoaded, subscribeThreads, workspaceStatus } = await import('../../src/features/threads')
const { getChatState } = await import('../../src/stores/chat-store')
const { runManagerTool } = await import('../../src/manager/manager-tool-runner')
const { getWorkflowRuns } = await import('../../src/stores/workflow-runs-store')
const { resumeWorkflowRun } = await import('../../src/lib/run-interruptions')
const { getTabLayoutState } = await import('../../src/stores/tab-layout-store')
const { getInbox } = await import('../../src/stores/inbox-store')
const { getProjectCatalog } = await import('../../src/stores/project-catalog-store')
const { getHostSettings } = await import('../../src/stores/host-settings-store')
const { useAutomationState, setAutomationsPageOpen } = await import('../../src/stores/automation-store')
const { getBots, setBotsPageOpen } = await import('../../src/stores/bots-store')
const { useDevicesSnapshot } = await import('../../src/stores/devices-store')
const { useChatAgents } = await import('../../src/lib/chat-agents')
const { getSidebarState, setBoardOpen } = await import('../../src/stores/sidebar-store')
const { getTasks, setTasks } = await import('../../src/stores/tasks-store')
const { getAppOverlays, setSkillsPageOpen, setProjectsPageOpen } = await import('../../src/stores/app-overlay-store')
const { getWorkflowsPage, openWorkflows } = await import('../../src/stores/workflows-store')
const { closePages } = await import('../../src/lib/app-pages')
const { chatSections, chatTree, mostPressing } = await import('../../src/lib/chat-list')
const { phaseOf, threadNeedsPerson } = await import('../../src/lib/turn-phase')
const { resumeTurn } = await import('../../src/chat-actions')

// ── The daemon's world ───────────────────────────────────────────────────

const workspace = (id: string, projectId: string | null, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId,
  name,
  path: `C:/src/${name}`,
  branch: projectId ? (extra.isPrimary === false ? `me/${name}` : 'main') : null,
  isPrimary: true,
  createdAt: T0 - 86_400_000,
  ...extra
})

const harness = (workspaces = ['w1', 'w2', 'w3', 'wf']): HarnessState =>
  ({
    host: { id: 'local', label: 'This computer', platform: 'win32' },
    projects: [
      { id: 'p1', name: 'app', path: 'C:/src/app', kind: 'git' },
      { id: 'p2', name: 'docs', path: 'C:/src/docs', kind: 'git' }
    ],
    workspaces: [
      workspace('w1', 'p1', 'app'),
      workspace('w2', 'p1', 'app-feature', { isPrimary: false }),
      workspace('w3', 'p2', 'docs'),
      workspace('wf', null, 'quick', { scratch: true })
    ].filter((w) => workspaces.includes(w.id)),
    floatingWorkspaceId: 'wf'
  }) as HarnessState

const sessionInfo = (id: string, workspaceId: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  workspaceId,
  cwd: `C:/src/${workspaceId}`,
  title: `Thread ${id}`,
  status: 'idle',
  createdAt: T0 - 10_000 + Number(id.slice(1)) * 100,
  turnStartedAt: null,
  lastActivityAt: T0 - 5_000 + Number(id.slice(1)) * 100,
  // Its last turn ended then and handed it to the person, as the daemon states.
  yourTurnSince: T0 - 5_000 + Number(id.slice(1)) * 100,
  agent: 'claude',
  ...extra
})

/** The daemon's session list; each step changes it and broadcasts it, as the daemon does. */
const list = new Map<string, SessionInfo>()
const put = (...infos: SessionInfo[]) => infos.forEach((s) => list.set(s.id, s))
const change = (id: string, patch: Partial<SessionInfo>) => list.set(id, { ...list.get(id)!, ...patch })
put(
  sessionInfo('s1', 'w1', { title: 'Fix the login form', yourTurnSince: T0 - 4_000 }),
  sessionInfo('s2', 'w1', { status: 'working', turnStartedAt: T0 - 2_000, yourTurnSince: null }),
  sessionInfo('s3', 'w2', { title: NEW_CHAT_TITLE }),
  sessionInfo('s4', 'w2', { parentId: 's2', origin: 'workflow', title: 'Step: review' }),
  sessionInfo('s5', 'w3', { archived: true, title: 'Old notes' })
)
const broadcastSessions = () => daemon.notify(HARNESS_NOTIFICATIONS.sessionsChanged, [...list.values()])

const terminal = (id: string, workspaceId: string, title: string): TerminalInfo => ({
  id,
  workspaceId,
  title,
  shell: 'pwsh',
  cwd: `C:/src/${workspaceId}`,
  createdAt: T0 - 1_000 + Number(id.slice(1)),
  exitCode: null
})

const run = (status: WorkflowRun['status'], steps: number, extra: Partial<WorkflowRun> = {}): WorkflowRun =>
  ({
    id: 'r1',
    workflowId: 'wfl1',
    projectId: 'p1',
    workflow: { id: 'wfl1', projectId: 'p1', name: 'Review', nodes: [], edges: [], updatedAt: T0 },
    task: 'Review the login form',
    status,
    currentNodeId: steps === 2 ? 'n2' : 'n1',
    workspaceId: 'w2',
    rounds: {},
    sessionsByNode: { n1: ['s4'] },
    steps: [
      { id: 'st1', nodeId: 'n1', label: 'Write', startedAt: T0, endedAt: steps > 1 ? T0 + 1_000 : null, outcome: steps > 1 ? 'done' : null, summary: '', sessionIds: ['s4'] },
      ...(steps > 1 ? [{ id: 'st2', nodeId: 'n2', label: 'Check', startedAt: T0 + 1_000, endedAt: null, outcome: null, summary: '', sessionIds: [] }] : [])
    ],
    createdAt: T0,
    ...extra
  }) as WorkflowRun

daemon.on('initialize', () => ({ protocolVersion: 1, agentCapabilities: {} }))
daemon.on(HARNESS_METHODS.stateGet, () => harness())
daemon.on(HARNESS_METHODS.sessionsList, () => [...list.values()])
daemon.on(HARNESS_METHODS.terminalsList, () => [terminal('t1', 'w1', 'pwsh')])
daemon.on(HARNESS_METHODS.shellsList, () => [{ id: 'pwsh', label: 'PowerShell', path: 'pwsh.exe' }])
daemon.on(HARNESS_METHODS.workflowRunsInterrupted, () => [])
daemon.on(HARNESS_METHODS.todosList, () => [{ id: 'todo1', text: 'Read the review', done: false, createdAt: T0 }])
daemon.on('_test/ping', () => ({}))

// ── What a step leaves ───────────────────────────────────────────────────

/** Waits until the window has handled everything the daemon sent before now. */
async function settle(): Promise<void> {
  // Replies come back over the same link, after whatever the daemon sent before them.
  await dc.harnessRequest('_test/ping' as never, {} as never, 'local')
  await Bun.sleep(1)
}

/** Each thread with its transcript, in the shape session-store kept them in. */
function threadsWithTranscripts() {
  return getThreads().map((t) => ({ ...t, items: getTranscript(t.id), loaded: isTranscriptLoaded(t.id) }))
}

function storeState() {
  const s = ss.getState()
  return {
    hosts: Object.fromEntries(
      Object.entries(s.hosts).map(([id, h]) => [id, { label: h.label, connection: h.connection, shells: h.shells, notice: h.notice, harnessWorkspaces: h.harness?.workspaces.map((w) => w.id) ?? null }])
    ),
    sessions: threadsWithTranscripts(),
    terminals: s.terminals,
    frontTab: front.frontTab(),
    activeSessionByWorkspace: s.activeSessionByWorkspace,
    unread: s.unread,
    rememberedHosts: s.rememberedHosts,
    dashboardOpen: s.dashboardOpen,
    editorTabs: s.editorTabs,
    floating: s.floating,
    startTabs: getStartTabs()
  }
}

function otherStores() {
  return {
    chat: getChatState(),
    tabLayout: getTabLayoutState(),
    workflowRuns: getWorkflowRuns(),
    inbox: getInbox(),
    projectCatalog: getProjectCatalog(),
    hostSettings: getHostSettings('local'),
    automations: readHook(() => useAutomationState((a) => a)),
    bots: getBots(),
    devices: readHook(() => useDevicesSnapshot()),
    chatAgents: readHook(() => useChatAgents('local'))
  }
}

/** What the sidebar, tabs and page switcher read from the state (suite 2). */
function selectors() {
  const s = ss.getState()
  const threads = getThreads()
  const phase = (x: (typeof threads)[number]) => phaseOf(x, now, 6)
  const tree = chatTree(threads, phase)
  const node = (n: (typeof tree)[number]) => ({ id: n.chat.id, status: n.status, phase: n.phase, children: n.children.map((c) => c.id) })
  const workspaces = ss.allWorkspaces().map((w) => w.id)
  const layout = getTabLayoutState()
  return {
    sections: chatSections(tree, getSidebarState().pinned ?? []).map((sec) => ({ id: sec.id, nodes: sec.nodes.map(node) })),
    mostPressing: mostPressing(tree)?.chat.id ?? null,
    phases: Object.fromEntries(threads.map((x) => [x.id, { phase: phase(x), needsPerson: threadNeedsPerson(phase(x), getTranscript(x.id).some((i) => i.kind === 'permission' && i.chosen === null)) }])),
    unread: Object.keys(s.unread).sort(),
    workspaceStatus: Object.fromEntries(workspaces.map((w) => [w, workspaceStatus(threads.filter((x) => x.workspaceId === w))])),
    frontTab: {
      bySessionStore: s.activeSessionByWorkspace,
      byTabLayout: Object.fromEntries(
        Object.entries(layout.layouts).map(([scope, l]) => [scope, { focusedGroupId: l.focusedGroupId, active: Object.fromEntries(Object.entries(l.groups).map(([g, group]) => [g, group.activeTabId])) }])
      )
    },
    placeForNew: front.placeForNew(),
    floatingWorkspaceId: ss.floatingWorkspaceId(),
    projects: ss.allProjects().map((p) => `${p.hostId}:${p.id}`),
    workspaces,
    pages: {
      dashboard: s.dashboardOpen,
      board: getSidebarState().boardOpen,
      tasks: getTasks().open,
      automations: readHook(() => useAutomationState((a) => a.pageOpen)),
      skills: getAppOverlays().skills,
      projects: getAppOverlays().projects,
      bots: getBots().pageOpen,
      workflows: getWorkflowsPage() !== null
    }
  }
}

/** Snapshots one step: the stores, the requests the window made, and the selectors. */
function pin(step: string) {
  const requests = daemon.takeRequests().filter((r) => !r.method.startsWith('_test/'))
  expect(normalise({ state: storeState(), requests })).toMatchSnapshot(`${step} — state`)
  expect(normalise(otherStores())).toMatchSnapshot(`${step} — other stores`)
  expect(normalise(selectors())).toMatchSnapshot(`${step} — selectors`)
}

const update = (sessionId: string, u: Record<string, unknown>) => daemon.notify('session/update', { sessionId, update: u })
const text = (t: string) => ({ type: 'text', text: t })

beforeAll(() => {
  localStorage.clear()
})

afterAll(() => {
  daemon.stop()
  setSystemTime()
})

// ── Steps ────────────────────────────────────────────────────────────────

describe('desktop store replay', () => {
  test('01 connect: initial state, sessions, terminals and shells arrive in one batch', async () => {
    await dc.connectHost('local')
    await settle()
    pin('01 connect')
  })

  test('02 the person opens threads; the session list changes status, moves a thread and adds one', async () => {
    nav.selectSession('s1')
    nav.selectSession('s3')
    at(1_000)
    change('s2', { status: 'idle', turnStartedAt: null, yourTurnSince: now, lastActivityAt: now })
    change('s1', { status: 'needs-you' })
    change('s3', { workspaceId: 'w1', cwd: 'C:/src/w1' })
    put(sessionInfo('s6', 'w3', { status: 'error', title: 'Broken build' }))
    broadcastSessions()
    await settle()
    pin('02 sessions changed')
  })

  test('03 a thread replays its transcript, with a live update racing the replay', async () => {
    daemon.on('session/load', (params) => {
      // A live update the daemon sends while the replay is under way, past what the replay holds.
      update(String(params.sessionId), { sessionUpdate: 'agent_message_chunk', content: text(' (live)') })
      return {
        _meta: {
          [SESSION_REPLAY_META.updates]: [
            { sessionUpdate: 'user_message_chunk', content: text('Please fix the login form'), messageId: 'm0' },
            { sessionUpdate: 'agent_message_chunk', content: text('Looking at it') },
            { sessionUpdate: 'tool_call', toolCallId: 'tc0', title: 'Read login.tsx', kind: 'read', status: 'pending', rawInput: { path: 'login.tsx' } },
            { sessionUpdate: 'tool_call_update', toolCallId: 'tc0', status: 'completed', content: [{ type: 'content', content: text('export function Login() {}') }] }
          ],
          [SESSION_REPLAY_META.replayedThrough]: 3
        }
      }
    })
    await ensureSessionLoaded('s1')
    await settle()
    pin('03 replay')
  })

  test('04 a turn streams: chunks, thinking, tools, a plan, usage, compaction and a notice', async () => {
    update('s1', { sessionUpdate: 'user_message_chunk', content: text('Also add a test'), messageId: 'm1' })
    update('s1', { sessionUpdate: 'user_message_chunk', content: { type: 'image', mimeType: 'image/png', data: 'AAAA' }, messageId: 'm1' })
    update('s1', { sessionUpdate: 'agent_thought_chunk', content: text('The form ') })
    update('s1', { sessionUpdate: 'agent_thought_chunk', content: text('needs a test.') })
    update('s1', { sessionUpdate: 'agent_message_chunk', content: text('Adding ') })
    update('s1', { sessionUpdate: 'agent_message_chunk', content: text('a test ') })
    update('s1', { sessionUpdate: 'agent_message_chunk', content: text('now.') })
    update('s1', { sessionUpdate: 'tool_call', toolCallId: 'tc1', title: 'Edit login.test.ts', kind: 'edit', status: 'in_progress', rawInput: { path: 'login.test.ts' }, _meta: { [CHAT_META.toolName]: 'Edit' } })
    update('s1', { sessionUpdate: 'tool_call', toolCallId: 'tc2', title: 'Run tests', kind: 'execute', status: 'pending', _meta: { [CHAT_META.toolName]: 'Bash', [CHAT_META.parentToolCallId]: 'tc1' } })
    update('s1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc1', status: 'completed', content: [{ type: 'content', content: text('1 file changed') }, { type: 'content', content: { type: 'image', mimeType: 'image/png', data: 'BBBB' } }] })
    update('s1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc2', title: 'Run tests (bun test)', status: 'failed' })
    update('s1', { sessionUpdate: 'plan', entries: [{ content: 'Write the test', status: 'completed', priority: 'high' }, { content: 'Run it', status: 'in_progress', priority: 'medium' }] })
    update('s1', { sessionUpdate: 'usage_update', used: 12_000, size: 200_000, cost: { amount: 0.42, currency: 'USD' } })
    update('s1', { sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'started' })
    update('s1', { sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'completed' })
    update('s1', { sessionUpdate: 'notice', title: 'Rate limited; retrying', severity: 'warning' })
    // An update for a thread whose transcript this window has not loaded is dropped.
    update('s2', { sessionUpdate: 'agent_message_chunk', content: text('not loaded') })
    await settle()
    pin('04 stream')
  })

  test('05 an optimistic send: working before the daemon says so, held over a stale list, settled by the turn', async () => {
    at(2_000)
    change('s1', { status: 'idle', yourTurnSince: now, lastActivityAt: now })
    broadcastSessions()
    await settle()
    let reply!: (v: unknown) => void
    daemon.on('session/prompt', () => new Promise((resolve) => (reply = resolve)))
    at(3_000)
    const sent = actions.sendPrompt('s1', 'hello', [{ mimeType: 'image/png', data: 'CCCC' }])
    await daemon.next('session/prompt')
    await settle()
    pin('05a sent, before the daemon reports')
    // The daemon's list from before it took the prompt: the send keeps the thread working.
    broadcastSessions()
    await settle()
    pin('05b stale list while in flight')
    at(3_500)
    change('s1', { status: 'working', turnStartedAt: now, yourTurnSince: null })
    broadcastSessions()
    update('s1', { sessionUpdate: 'user_message_chunk', content: text('hello'), messageId: 'm2' })
    update('s1', { sessionUpdate: 'agent_message_chunk', content: text('Hi.') })
    await settle()
    at(6_600)
    reply({ stopReason: 'end_turn' })
    expect(await sent).toBe(true)
    await settle()
    // What the host reported while the prompt was in flight takes effect with the reply.
    pin('05c replied, before the next list')
    change('s1', { status: 'idle', turnStartedAt: null, yourTurnSince: now, lastActivityAt: now })
    broadcastSessions()
    await settle()
    pin('05d turn ended')
    // A turn so short the host never listed it working: its idle list is held, then applied by the reply.
    let fast!: (v: unknown) => void
    daemon.on('session/prompt', () => new Promise((resolve) => (fast = resolve)))
    at(7_000)
    const quick = actions.sendPrompt('s1', 'quick one')
    await daemon.next('session/prompt')
    change('s1', { yourTurnSince: now + 100, lastActivityAt: now + 100 })
    broadcastSessions()
    await settle()
    pin('05e fast turn, idle list held')
    fast({ stopReason: 'end_turn' })
    expect(await quick).toBe(true)
    await settle()
    pin('05f fast turn, held list applied by the reply')
  })

  test('06 a send the daemon does not take puts the thread back', async () => {
    daemon.on('session/prompt', () => ({ stopReason: 'end_turn', _meta: PROMPT_NOT_SENT_REPLY_META }))
    at(7_000)
    expect(await actions.sendPrompt('s3', 'not now')).toBe(false)
    await settle()
    pin('06 not sent')
  })

  test('07 a send that fails adds an error notice', async () => {
    daemon.on('session/prompt', () => {
      throw new Error('Agent crashed')
    })
    daemon.on('session/load', () => ({ _meta: { [SESSION_REPLAY_META.updates]: [], [SESSION_REPLAY_META.replayedThrough]: 0 } }))
    await ensureSessionLoaded('s3')
    at(8_000)
    expect(await actions.sendPrompt('s3', 'try again')).toBe(true)
    await settle()
    pin('07 send failed')
  })

  test('08 resuming a turn shows working at once, and reverts with a notice when the daemon refuses', async () => {
    daemon.on(HARNESS_METHODS.sessionResumeTurn, () => ({}))
    at(9_000)
    await resumeTurn('s6', 'continue')
    await settle()
    pin('08a resume taken')
    daemon.on('session/load', () => ({ _meta: { [SESSION_REPLAY_META.updates]: [], [SESSION_REPLAY_META.replayedThrough]: 0 } }))
    await ensureSessionLoaded('s6')
    daemon.on(HARNESS_METHODS.sessionResumeTurn, () => {
      throw new Error('Nothing to resume')
    })
    await resumeTurn('s6', 'retry')
    await settle()
    pin('08b resume refused')
  })

  test('09 approvals: asked, answered here, answered elsewhere, and expired by the turn ending', async () => {
    const ask = (askId?: string) =>
      daemon.request('session/request_permission', {
        sessionId: 's1',
        toolCall: { toolCallId: `ask-${askId ?? 'here'}`, title: 'rm -rf build', rawInput: { command: 'rm -rf build' }, _meta: { [CHAT_META.toolName]: 'Bash' } },
        options: [
          { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
          { optionId: 'deny', name: 'Deny', kind: 'reject_once' }
        ],
        ...(askId ? { _meta: { [PERMISSION_ASK_META.askId]: askId } } : {})
      })
    const first = ask()
    await settle()
    pin('09a asked')
    const card = getTranscript('s1').findLast((i) => i.kind === 'permission')!
    expect(answerPermission((card as { requestId: string }).requestId, 'allow')).toBe(true)
    const firstReply = await first
    await settle()
    pin('09b answered here')
    const second = ask('a2')
    await settle()
    daemon.notify(PERMISSION_ASK_NOTIFICATIONS.resolved, { askId: 'a2', optionId: 'deny' })
    const secondReply = await second
    await settle()
    pin('09c answered elsewhere')
    const third = ask('a3')
    await settle()
    // The turn ends with the ask open: the window stops waiting on it.
    change('s1', { status: 'working', turnStartedAt: now, yourTurnSince: null })
    broadcastSessions()
    await settle()
    change('s1', { status: 'idle', turnStartedAt: null, yourTurnSince: now })
    broadcastSessions()
    const thirdReply = await third
    await settle()
    pin('09d expired by the turn ending')
    expect(normalise({ firstReply, secondReply, thirdReply })).toMatchSnapshot('09 replies the daemon got')
  })

  test('10 terminals: the broadcast, a create reply, a close, and a broadcast from before the close', async () => {
    daemon.notify(HARNESS_NOTIFICATIONS.terminalsChanged, [terminal('t1', 'w1', 'pwsh'), terminal('t2', 'w1', 'bun test')])
    await settle()
    pin('10a broadcast')
    daemon.on(HARNESS_METHODS.terminalCreate, () => terminal('t3', 'w3', 'pwsh'))
    await dc.createTerminal('w3')
    await settle()
    pin('10b created')
    daemon.on(HARNESS_METHODS.terminalClose, () => ({}))
    dc.closeTerminal('t2')
    await settle()
    pin('10c closed here')
    // The daemon's list from before it closed t2 arrives after the close.
    daemon.notify(HARNESS_NOTIFICATIONS.terminalsChanged, [terminal('t1', 'w1', 'pwsh'), terminal('t2', 'w1', 'bun test'), terminal('t3', 'w3', 'pwsh')])
    await settle()
    pin('10d stale broadcast after the close')
  })

  test('11 workflow runs: two steps broadcast, then an older resume reply, then an interruption', async () => {
    daemon.notify(WORKFLOW_NOTIFICATIONS.workflowRunChanged, run('running', 1))
    await settle()
    pin('11a step 1 running')
    daemon.notify(WORKFLOW_NOTIFICATIONS.workflowRunChanged, run('running', 2))
    await settle()
    pin('11b step 2 running')
    // A resume's reply carrying the run as it was when the request was taken.
    daemon.on(HARNESS_METHODS.workflowRunResume, () => run('running', 1))
    expect(await resumeWorkflowRun('local', 'r1')).toBe(true)
    await settle()
    pin('11c older resume reply')
    daemon.notify(WORKFLOW_NOTIFICATIONS.workflowRunChanged, run('failed', 2, { interrupted: true, endReason: 'The daemon closed' }))
    await settle()
    pin('11d interrupted')
  })

  test('12 host facts: settings, automations, agents, todos, catalog, devices and bots', async () => {
    daemon.notify(SETTINGS_NOTIFICATIONS.settingsChanged, { commitMessages: 'claude', titleModel: null })
    daemon.notify(AUTOMATION_NOTIFICATIONS.automationsChanged, { automations: [{ id: 'au1', name: 'Nightly', enabled: true }], runs: [] })
    daemon.notify(CHAT_AGENT_NOTIFICATIONS.chatAgentsChanged, [{ id: 'claude', label: 'Claude', status: 'ready' }])
    daemon.notify(TODO_NOTIFICATIONS.todosChanged, [{ id: 'todo1', text: 'Read the review', done: true, createdAt: T0 }])
    daemon.notify(PROJECT_CATALOG_NOTIFICATIONS.projectCatalogChanged, [{ id: 'cp1', name: 'app', locations: [{ hostId: 'local', projectId: 'p1' }] }])
    daemon.notify(REMOTE_DEVICE_NOTIFICATIONS.devicesChanged, { devices: [{ id: 'phone1', name: 'Phone' }], pairing: null })
    daemon.notify(BOT_NOTIFICATIONS.botsChanged, [{ id: 'bot1', name: 'Helper' }])
    daemon.notify(BOT_NOTIFICATIONS.noticesChanged, [{ id: 'n1', text: 'Connected' }])
    await settle()
    pin('12 host facts')
  })

  test('13 the daemon deletes a worktree: its threads and the view on it go', async () => {
    nav.selectSession('s4')
    await settle()
    pin('13a a thread of the worktree in front')
    daemon.notify(HARNESS_NOTIFICATIONS.stateChanged, harness(['w1', 'w3', 'wf']))
    await settle()
    pin('13b worktree deleted')
  })

  test('14 pages: two opened together stay open until closePages runs', async () => {
    ss.setDashboardOpen(true)
    setBoardOpen(true)
    setTasks({ open: true })
    setAutomationsPageOpen(true)
    setSkillsPageOpen(true)
    setProjectsPageOpen(true)
    setBotsPageOpen(true)
    openWorkflows({ hostId: 'local', projectId: 'p1' } as never)
    pin('14a every page flag set')
    const open = selectors().pages
    closePages(open, 'board')
    pin('14b closePages keeps the board')
  })

  test("14m a manager agent's call runs in this window and its reply goes back", async () => {
    const call = { callerSessionId: 's1', tool: 'list_hosts' as const, args: {} }
    expect(await daemon.request(MANAGER_METHODS.managerCall, call)).toEqual(await runManagerTool(call))
    const bad = { callerSessionId: 's1', tool: 'read_session' as const, args: {} }
    const reply = (await daemon.request(MANAGER_METHODS.managerCall, bad)) as { isError?: boolean }
    expect(reply).toEqual(await runManagerTool(bad))
    expect(reply.isError).toBe(true)
    daemon.takeRequests()
  })

  test('15 the link drops: the host goes offline and open approvals expire', async () => {
    const ask = daemon.request('session/request_permission', {
      sessionId: 's1',
      toolCall: { toolCallId: 'ask-drop', title: 'git push' },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
    }).catch(() => 'link closed')
    await settle()
    daemon.drop()
    await ss.whenState((s) => s.hosts.local?.connection.kind === 'offline', 5_000)
    await ask
    pin('15 offline')
  })

  // Not pinned: what a long transcript load costs and that it lands as the live path would build it
  // (docs/specs/light-long-threads.md).
  test('16 a transcript load is one write, however long, and builds what applying it update by update builds', async () => {
    const { publish } = await import('../../src/daemon/events')
    const { longThreadUpdates } = await import('../../scripts/seed-long-thread')
    const { applyChatUpdate, loadTranscript } = await import('../../src/features/threads')
    const open = { sessionUpdate: 'tool_call', toolCallId: 'still-open', status: 'in_progress', title: 'bun test', kind: 'execute' }
    const updates = [
      ...longThreadUpdates('t', 50),
      open,
      { sessionUpdate: 'agent_message_chunk', content: { type: 'image', mimeType: 'image/png', data: 'AA' } },
      { sessionUpdate: 'notice', title: 'Stopped', _meta: { [TURN_RECOVERY_META.turnEnd]: { reason: 'interrupted' } } },
      { sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'running' },
      { sessionUpdate: 'compaction_update', compactionId: 'c1', status: 'done' },
      { sessionUpdate: 'plan', entries: [{ content: 'ship it', status: 'pending', priority: 'medium' }] },
      { sessionUpdate: 'tool_call_update', toolCallId: 'never-started', status: 'completed' },
      { sessionUpdate: 'user_message_chunk', messageId: 'm-last', content: { type: 'image', mimeType: 'image/png', data: 'BB' } },
      { sessionUpdate: 'user_message_chunk', messageId: 'm-last', content: { type: 'text', text: 'and this' } }
    ]
    const notes = (sessionId: string) => updates.map((update) => ({ sessionId, update: update as never }))
    loadTranscript('s1', () => [])
    loadTranscript('s3', () => [])
    // The live path, one update at a time, for comparison.
    for (const note of notes('s3')) applyChatUpdate(note)
    let heard = 0
    let searches = 0
    const findIndex = Array.prototype.findIndex
    Array.prototype.findIndex = function (this: unknown[], ...args: Parameters<typeof findIndex>) {
      if (this.length > 100) searches++
      return findIndex.apply(this, args)
    }
    const stop = subscribeThreads(() => heard++)
    try {
      publish('session/replayed', { sessionId: 's1', notifications: notes('s1') })
    } finally {
      stop()
      Array.prototype.findIndex = findIndex
    }
    expect(updates.length).toBeGreaterThan(300)
    expect(heard).toBe(1)
    // No search of the whole transcript per update: the load stays linear in its length.
    expect(searches).toBe(0)
    expect(getTranscript('s1')).toEqual(getTranscript('s3'))
  })
})

import { afterAll, describe, expect, setSystemTime, test } from 'bun:test'
import './browser-globals'
import * as React from 'react'
import { startFakeDaemon } from './fake-daemon'
import { normalise } from './normalise'
import { HARNESS_METHODS, HARNESS_NOTIFICATIONS, SESSION_REPLAY_META, type HarnessState, type SessionInfo, type TerminalInfo } from '@zomfy/protocol'

// Panes baseline (docs/refactor/plan/project-panes.md, leaf P0): what each split pane of the window
// shows and acts on, pinned before the panes refactor and updated at leaf P6c to project panes
// (docs/specs/project-panes.md). Two scripted daemons (this computer and a
// WSL host) feed the real stores; the real PaneArea and TabGroupPane components are run under a
// stand-in hook dispatcher (no DOM), and what they hand to their children (the strip's tabs and
// context, the sidebar's and the drawer's workspace, the empty pane) is snapshotted after each step,
// with the tab layout, the window's "current workspace" readers and the requests the window made.
// It pins what the code does today, right or wrong; a behaviour-preserving step must leave every
// snapshot as it is, and a step behind a spec changes only what that spec says.
// panes-baseline.test.ts runs this file in a process of its own, as desktop-baseline.test.ts does.

if (!process.env.ZOMFY_BASELINE) throw new Error('Run through tests/panes-baseline.test.ts')

// What the components touch at load and render beyond browser-globals: no DOM is drawn.
const g = globalThis as Record<string, unknown>
const node = (): Record<string, unknown> => ({
  style: {},
  dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  setAttribute() {},
  removeAttribute() {},
  toggleAttribute() {},
  getAttribute: () => null,
  hasAttribute: () => false,
  appendChild() {},
  insertBefore() {},
  removeChild() {},
  addEventListener() {},
  removeEventListener() {},
  getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0 })
})
g.open = () => null
g.HTMLElement ??= class {}
g.document ??= {
  documentElement: node(),
  body: node(),
  head: node(),
  createElement: node,
  createElementNS: node,
  createTextNode: node,
  getElementById: () => null,
  getElementsByTagName: () => [node()],
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
  activeElement: null,
  hasFocus: () => true,
  visibilityState: 'visible'
}

const T0 = Date.UTC(2026, 0, 1, 9, 0, 0)
setSystemTime(new Date(T0))

const local = startFakeDaemon()
const wsl = startFakeDaemon()
process.env.VITE_HARNESS_DAEMON = local.info
// A WSL host is reached through the desktop app; connectHost asks it for the daemon only while this is set.
g.__TAURI_INTERNALS__ = { invoke: async (cmd: string) => (cmd === 'start_wsl_daemon' ? wsl.info : null), transformCallback: () => 0 }

;(await import('../../src/app/thread-events')).startThreadEvents()
;(await import('../../src/app/host-events')).startHostEvents()
;(await import('../../src/features/master')).startMasterEvents()
const dc = await import('../../src/daemon-connection')
const ss = await import('../../src/session-store')
const front = await import('../../src/lib/front-tab')
const { getStartTabs } = await import('../../src/stores/start-tab-store')
const startTabs = await import('../../src/app/start-tabs')
const layoutKey = await import('../../src/lib/layout-key')
const nav = await import('../../src/app/thread-navigation')
const layoutStore = await import('../../src/features/layout')
const layoutTree = await import('../../src/features/layout')
const { WINDOW_TABS } = await import('../../src/lib/window-role')
const { PaneArea } = await import('../../src/components/PaneArea')
const model = await import('../../src/components/tab-layout/tab-model')
const { useOpenPaneProjects } = await import('../../src/components/tab-layout/PaneContext')
const { usePinnedLeaves } = await import('../../src/components/tab-layout/NewTabMenu')
const { focusedFolderId } = await import('../../src/lib/folder-navigation')
const { setSetting } = await import('../../src/stores/settings-store')
const { DEFAULT_SHELL_PIN, shellPin } = await import('../../src/lib/new-tab-pins')
const { installTerminalCommands } = await import('../../src/components/tab-layout/terminal-commands')
const { runCommand } = await import('../../src/keybindings/keybinding-registry')
const groupCommands = await import('../../src/components/tab-layout/tab-group-commands')
installTerminalCommands()

// ── The daemons' world ───────────────────────────────────────────────────

const WSL = 'wsl:Ubuntu'
const folder = (id: string, projectId: string | null, path: string, extra: Record<string, unknown> = {}) => ({
  id,
  projectId,
  name: id,
  path,
  branch: projectId ? 'main' : null,
  isPrimary: true,
  createdAt: T0 - 86_400_000,
  ...extra
})
const localHarness = {
  host: { id: 'local', label: 'This computer', platform: 'win32' },
  projects: [
    { id: 'p1', name: 'app', path: 'C:/src/app', kind: 'git' },
    { id: 'p2', name: 'docs', path: 'C:/src/docs', kind: 'git' }
  ],
  folders: [
    folder('w1', 'p1', 'C:/src/app'),
    folder('w2', 'p1', 'C:/src/app-feature', { isPrimary: false, branch: 'me/feature' }),
    folder('w3', 'p2', 'C:/src/docs'),
    folder('wq', null, 'C:/tmp/quick', { scratch: true })
  ],
  floatingFolderId: null
} as unknown as HarnessState
const wslHarness = {
  host: { id: WSL, label: 'Ubuntu', platform: 'linux' },
  projects: [{ id: 'p9', name: 'app', path: '/home/me/app', kind: 'git' }],
  folders: [folder('w9', 'p9', '/home/me/app')],
  floatingFolderId: null
} as unknown as HarnessState

// The daemon states each thread's project: its folder's (docs/refactor/plan/thread-place.md, C1).
const FOLDER_PROJECT: Record<string, string | null> = { w1: 'p1', w2: 'p1', w3: 'p2', wq: null, w9: 'p9' }
const session = (id: string, folderId: string, title: string): SessionInfo => ({
  id,
  folderId: folderId,
  projectId: FOLDER_PROJECT[folderId] ?? null,
  cwd: `C:/src/${folderId}`,
  title,
  status: 'idle',
  createdAt: T0 - 10_000 + Number(id.slice(1)) * 100,
  turnStartedAt: null,
  lastActivityAt: T0 - 5_000 + Number(id.slice(1)) * 100,
  agent: 'claude'
})
const terminal = (id: string, folderId: string, shellId: string): TerminalInfo =>
  ({ id, folderId, title: shellId, shellId, createdAt: T0, cols: 80, rows: 24 }) as unknown as TerminalInfo

const localSessions = [session('s1', 'w1', 'Fix the login form'), session('s2', 'w2', 'Feature work'), session('s3', 'w3', 'Write the guide'), session('s6', 'wq', 'A quick question'), session('s8', 'w3', 'Fix the broken links')]
const localTerminals: TerminalInfo[] = []
const wslTerminals: TerminalInfo[] = []

for (const [daemon, harness, sessions, terminals, shells] of [
  [local, localHarness, localSessions, localTerminals, [{ id: 'pwsh', label: 'PowerShell', path: 'pwsh.exe' }]],
  [wsl, wslHarness, [] as SessionInfo[], wslTerminals, [{ id: 'bash', label: 'bash', path: '/bin/bash' }]]
] as const) {
  daemon.on('initialize', () => ({ protocolVersion: 1, agentCapabilities: {} }))
  daemon.on(HARNESS_METHODS.stateGet, () => harness)
  daemon.on(HARNESS_METHODS.sessionsList, () => sessions)
  daemon.on(HARNESS_METHODS.terminalsList, () => terminals)
  daemon.on(HARNESS_METHODS.shellsList, () => shells)
  daemon.on(HARNESS_METHODS.workflowRunsInterrupted, () => [])
  daemon.on(HARNESS_METHODS.todosList, () => [])
  daemon.on('session/load', () => ({ _meta: { [SESSION_REPLAY_META.updates]: [], [SESSION_REPLAY_META.replayedThrough]: 0 } }))
  daemon.on('_test/ping', () => ({}))
}
let nextTerminal = 1
for (const [daemon, list] of [
  [local, localTerminals],
  [wsl, wslTerminals]
] as const) {
  daemon.on(HARNESS_METHODS.terminalCreate, (params) => {
    const made = terminal(`t${nextTerminal++}`, String(params.folderId), String(params.shellId ?? 'default'))
    list.push(made)
    return made
  })
}

// ── Running the components without a DOM ─────────────────────────────────

type Element = { type: unknown; props: Record<string, unknown> }

/** Runs `render` under a stand-in dispatcher, then the effects it asked for (cleanups are not run). */
function run<T>(render: () => T): T {
  const internals = (React as unknown as Record<string, { H: unknown }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE!
  const before = internals.H
  const effects: (() => unknown)[] = []
  const later = (fn: () => unknown) => void effects.push(fn)
  internals.H = {
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
    useEffect: later,
    useLayoutEffect: later,
    useInsertionEffect: () => undefined,
    useRef: (initial: unknown) => ({ current: initial }),
    useMemo: (make: () => unknown) => make(),
    useCallback: (fn: unknown) => fn,
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, () => undefined],
    useReducer: (_reduce: unknown, initial: unknown) => [initial, () => undefined],
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useId: () => 'id',
    useTransition: () => [false, (fn: () => void) => fn()],
    useDeferredValue: (value: unknown) => value,
    useDebugValue: () => undefined
  }
  try {
    const value = render()
    internals.H = before
    for (const effect of effects) effect()
    return value
  } finally {
    internals.H = before
  }
}

const nameOf = (type: unknown): string => {
  if (typeof type === 'function') return type.name
  const t = type as { type?: unknown; displayName?: string } | null
  return t?.displayName ?? (t?.type ? nameOf(t.type) : String(type))
}

/** Every element under `tree` (through children and render props that are elements). */
function elements(tree: unknown, out: Element[] = []): Element[] {
  if (Array.isArray(tree)) for (const child of tree) elements(child, out)
  else if (tree && typeof tree === 'object' && 'props' in tree) {
    const el = tree as Element
    out.push(el)
    for (const value of Object.values(el.props)) if (value && typeof value === 'object') elements(value, out)
  }
  return out
}
const find = (tree: unknown, name: string) => elements(tree).find((el) => nameOf(el.type) === name)

/** What each pane of the window draws: the window's tabs rendered twice, so effects settle. */
function panes() {
  run(() => PaneArea({ layoutKey: WINDOW_TABS, emptyHint: 'empty' }))
  const tabs = run(() => PaneArea({ layoutKey: WINDOW_TABS, emptyHint: 'empty' }))
  const split = find(tabs, 'SplitLayout')!
  const root = split.props.node as Parameters<typeof layoutTree.leafGroupIds>[0]
  const renderLeaf = split.props.renderLeaf as (groupId: string) => Element | null
  return layoutTree.leafGroupIds(root).map((groupId) => {
    const leaf = renderLeaf(groupId)!
    const pane = run(() => (leaf.type as { type: (props: unknown) => unknown }).type(leaf.props))
    const strip = find(pane, 'TabStrip')!
    const sidebar = find(pane, 'PaneSidebar')
    const empty = find(pane, 'EmptyPane')
    const drawer = find(pane, 'ToolDrawer')
    return {
      groupId,
      focused: leaf.props.isFocused,
      tabs: (leaf.props.tabs as { id: string }[]).map((t) => t.id),
      active: leaf.props.activeId,
      context: (strip.props.pane as { toolsFolder: string | null }).toolsFolder,
      shown: (strip.props.tabs as { id: string }[]).map((t) => t.id),
      sidebar: sidebar ? sidebar.props.folderId : null,
      empty: empty ? empty.props.folderId : find(pane, 'WindowEmptyPane') ? 'window' : null,
      drawer: drawer ? drawer.props.folderId : null
    }
  })
}

function readers() {
  const s = ss.getState()
  const open = run(() => useOpenPaneProjects())
  return {
    frontTab: front.frontTab(),
    frontTabByKey: s.frontTabByKey,
    startTabs: getStartTabs(),
    focusedFolderId: focusedFolderId(),
    placeForNew: front.placeForNew(),
    openPanes: { open: [...open.open].sort(), focused: open.focused },
    scopes: { w1: layoutKey.layoutKeyOf('w1'), w3: layoutKey.layoutKeyOf('w3'), w9: layoutKey.layoutKeyOf('w9') }
  }
}

const requests = () => ({
  local: local.takeRequests().filter((r) => r.method !== '_test/ping'),
  wsl: wsl.takeRequests().filter((r) => r.method !== '_test/ping')
})

async function settle(): Promise<void> {
  await dc.harnessRequest('_test/ping' as never, {} as never, 'local')
  if (ss.getState().hosts[WSL]?.connection.kind === 'connected') await dc.harnessRequest('_test/ping' as never, {} as never, WSL)
  await Bun.sleep(1)
}

async function pin(step: string): Promise<void> {
  await settle()
  const shown = panes()
  const layouts = layoutStore.getTabLayoutState().layouts
  expect(normalise({ panes: shown, readers: readers(), layouts, requests: requests() })).toMatchSnapshot(step)
}

const windowTabs = () => run(() => model.useTabs(WINDOW_TABS))
const focusedPane = () => panes().find((p) => p.focused)!
/** Runs the pinned "+" leaf `pin` of the focused pane, as its button does. */
function runPin(pin: string): void {
  const leaves = run(() => usePinnedLeaves(focusedPane().context as string | null))
  const leaf = leaves.find((l) => l.pin === pin)
  if (!leaf?.item) throw new Error(`pin ${pin} has no leaf here`)
  leaf.item.run()
}

afterAll(() => {
  local.stop()
  wsl.stop()
  setSystemTime()
})

// ── Steps ────────────────────────────────────────────────────────────────

describe('panes baseline', () => {
  test('01 connect this computer: one pane', async () => {
    await dc.connectHost('local')
    await pin('01 connect')
  })

  test('02 open an app thread from the sidebar: the pane takes app', async () => {
    nav.selectSession('s1')
    await pin('02 app thread')
  })

  test('03 open a docs thread: the focused pane switches to docs, the app tab leaves with app', async () => {
    nav.selectSession('s3')
    await pin('03 docs thread')
  })

  test('04 open the app thread again: the pane switches back to app, its tab back', async () => {
    nav.selectSession('s1')
    await pin('04 app again')
  })

  test('05 drop the docs thread, which docs remembers, on the right edge: a new pane of docs', async () => {
    const group = layoutStore.layoutFor(WINDOW_TABS).focusedGroupId
    groupCommands.openChatAt(WINDOW_TABS, 's3', { kind: 'split', groupId: group, side: 'right', mode: 'half' })
    await pin('05 split')
  })

  test('06 focus the left pane and press the default terminal pin: a shell in its tools folder', async () => {
    const left = panes()[0]!.groupId
    groupCommands.focusGroup(WINDOW_TABS, left)
    runPin(DEFAULT_SHELL_PIN)
    await pin('06 default terminal')
  })

  test('07 connect WSL and press its shell pin: a WSL terminal tab in the pane, which keeps its project', async () => {
    g.isTauri = true
    await dc.connectHost(WSL)
    g.isTauri = false
    setSetting('newTabPins', [DEFAULT_SHELL_PIN, shellPin(WSL, 'bash')])
    await settle()
    runPin(shellPin(WSL, 'bash'))
    await pin('07 wsl terminal')
  })

  test('08 a browser tab in front changes nothing about the pane', async () => {
    model.openBrowserTab(focusedPane().context as string, 'https://example.com')
    await pin('08 browser tab')
  })

  test('09 open a quick thread: the focused pane switches to No project, its tabs leave with app', async () => {
    nav.selectSession('s6')
    await pin('09 quick thread')
  })

  test('10 the New thread tab from docs, then with No project', async () => {
    startTabs.openStartTab({ folderId: 'w3' })
    await pin('10a new thread from docs')
    startTabs.openStartTab({ project: null })
    await pin('10b new thread no project')
  })

  test('11 preview a worktree thread: no app pane, so the focused pane switches to app, whose tabs come back', async () => {
    nav.previewSession('s2')
    await pin('11 preview worktree thread')
  })

  test('11b the default terminal pin in the worktree pane: a shell in the worktree', async () => {
    runPin(DEFAULT_SHELL_PIN)
    await pin('11b default terminal in worktree')
  })

  test('12 close the front tab: the pane falls back to its last tab', async () => {
    const front = focusedPane().active as string
    const tab = windowTabs().find((t) => t.id === front)!
    model.closeTabs(WINDOW_TABS, [tab])
    await pin('12 close front tab')
  })

  test('12b close the worktree thread too: the tools folder goes back to the app thread last in front', async () => {
    const front = focusedPane().active as string
    const tab = windowTabs().find((t) => t.id === front)!
    model.closeTabs(WINDOW_TABS, [tab])
    await pin('12b close the worktree thread')
  })

  test('14 with the app pane focused, open another docs thread: it opens in the docs pane', async () => {
    groupCommands.focusGroup(WINDOW_TABS, panes()[0]!.groupId)
    nav.selectSession('s8')
    await pin('14 a pane of its project')
  })

  test('15 a WSL terminal in front of the app pane, then terminal.new: a shell in the pane tools folder, not the WSL folder', async () => {
    const left = layoutTree.leafGroupIds(layoutStore.layoutFor(WINDOW_TABS).root)[0]!
    model.activateTab(WINDOW_TABS, left, 't2')
    await settle()
    panes()
    runCommand('terminal.new')
    await pin('15 terminal.new follows the focused pane')
  })

  // A split that makes a new pane moves the focus to it (docs/specs/project-panes.md, "The model").
  // It opens the project's threads no pane holds (docs/specs/project-opens-its-threads.md): s2, closed at 12b.
  test('16 split right from the header: the new pane, with the threads no pane holds, takes the focus, the row stays equal', async () => {
    const from = layoutStore.layoutFor(WINDOW_TABS).focusedGroupId
    groupCommands.splitProjectRight(WINDOW_TABS, from)
    await pin('16 split right')
    expect(focusedPane().groupId).not.toBe(from)
    expect(focusedPane().tabs).toEqual(['s2'])
  })

  test('17 a project dropped on the outer edge of a pane not focused: its new pane takes the focus, the row equal', async () => {
    const before = panes().map((p) => p.groupId)
    groupCommands.dropProjectAt(WINDOW_TABS, before[0]!, { hostId: 'local', projectId: 'p2' }, { side: 'left', mode: 'equal' })
    await pin('17 project on an edge')
    expect(before).not.toContain(focusedPane().groupId)
  })

  test('18 a tab split off: its new pane takes the focus', async () => {
    const from = panes().find((p) => p.tabs.length > 1)!
    groupCommands.splitTabTo(WINDOW_TABS, from.tabs[0]!, from.groupId, 'down')
    await pin('18 tab split off')
    expect(focusedPane().groupId).not.toBe(from.groupId)
    expect(focusedPane().tabs).toEqual([from.tabs[0]!])
  })
})

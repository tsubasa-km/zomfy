import { nextUntitledName } from '@/lib/untitled-files'
import { useSyncExternalStore } from 'react'
import type * as acp from '@agentclientprotocol/sdk'
import type {
  HarnessState,
  Project,
  SessionInfo,
  SessionStatus,
  ShellOption,
  TerminalInfo,
  TurnEndMeta,
  TurnResumeKind,
  PromptOrigin,
  Workspace
} from '@zomfy/protocol'
import { LEGACY_NEW_CHAT_TITLE, NEW_CHAT_TITLE, mentionsToPlainText } from '@zomfy/protocol'
import { WINDOW_ROLE, WINDOW_WORKSPACE_ID } from '@/lib/window-role'
import { SendsInFlight } from '@/lib/sends-in-flight'
import {
  carriesOverOpenChats,
  carryOverOpenChats,
  getTabLayoutState,
  groupOfTab,
  hideChats,
  keepTab,
  layoutFor,
  placeTab,
  previewTabOf,
  removeTabsFromLayout,
  seedWindowLayout,
  setPreviewTab,
  setTabMeta,
  setTabScopeResolver,
  setTabSetResolver,
  showChat,
  tabScope,
  WINDOW_TABS
} from '@/stores/tab-layout-store'
import { openWorkflows } from '@/stores/workflows-store'
import { getSidebarState, useSidebarStore } from '@/stores/sidebar-store'
import { hidePaneSidebar, paneSidebarKey, showPaneSidebar, togglePaneSidebar } from '@/stores/pane-sidebar-store'
import { forgetHostSnapshot, hostSnapshot, saveHostSnapshot, saveSessionsSnapshot, sessionsSnapshot } from '@/lib/host-snapshots'
import {
  appendPane,
  insertPane,
  isLeaf,
  keepPanes,
  movePane,
  paneLeaves,
  panesFromColumns,
  readPaneTree,
  removePane,
  replacePane,
  resizePanes,
  swapPanes,
  type PaneNode,
  type PaneSide
} from '@/lib/pane-tree'
import { hostedProjects, hostedWorkspaces } from '@/lib/host-lists'
import { sameTerminal } from '@/lib/same-terminal'
import { t } from '@/i18n/i18n'
import { marksUnread } from '@/lib/child-threads'
import { getSetting } from '@/stores/settings-store'
import { startTabSet, workspaceSet } from '@/lib/pane-context'

export type { SessionStatus }

export type ChatImage = { mimeType: string; data: string }

export type ThreadItem =
  | { kind: 'user'; text: string; messageId?: string; images?: ChatImage[]; resumed?: TurnResumeKind; origin?: PromptOrigin }
  | { kind: 'agent'; text: string }
  | { kind: 'thought'; text: string }
  | { kind: 'notice'; text: string; severity?: string; turnEnd?: TurnEndMeta; runId?: string }
  | { kind: 'compaction'; id: string; status: string }
  | {
      kind: 'tool'
      id: string
      title: string
      toolKind: acp.ToolKind
      /** An ACP ToolCallStatus, or STOPPED_TOOL (stopped-tools.ts). */
      status: string
      input: unknown
      output: string
      /** Images the tool returned (a screenshot, an image it read). */
      images?: ChatImage[]
      /** Claude's tool name (TodoWrite, Task, Edit…), when the daemon reports it. */
      toolName?: string
      /** The Task call whose subagent made this call. */
      parentId?: string | null
    }
  | {
      kind: 'permission'
      requestId: string
      title: string
      /** The tool call's input (an ExitPlanMode plan, a command). */
      input?: unknown
      /** The tool asking, as the agent names it (absent from older daemons and other agents). */
      toolName?: string
      options: acp.PermissionOption[]
      /** The picked option's id, EXPIRED_APPROVAL, or null while it waits. */
      chosen: string | null
      /** The person's answers, when the ask was an agent's questions (AskUserQuestion). */
      answers?: Record<string, string>
    }

/** 'local' is the desktop's own OS; 'wsl:<distro>' a daemon inside WSL; 'ssh:<alias or user@host[:port]>' one on an SSH host. */
export type HostId = string

/** The daemon owns status, title and timing; the window adds the transcript it has loaded. */
export interface Session extends Omit<SessionInfo, 'workspaceId'> {
  hostId: HostId
  workspaceId: string
  items: ThreadItem[]
  /** Whether this window has the transcript (created here, or replayed with session/load). */
  loaded: boolean
}

export type HostedTerminal = TerminalInfo & { hostId: HostId }
export type HostedProject = Project & { hostId: HostId }
export type HostedWorkspace = Workspace & { hostId: HostId }

/**
 * What is known about a remote host's daemon while this window cannot use it. Loss of contact is
 * never evidence the daemon died, so an unreachable host is `unverifiable`, not `exited`.
 */
export type DaemonVerdict = 'live' | 'unverifiable' | 'exited'

export type ConnectionState =
  | { kind: 'connecting' }
  | { kind: 'connected'; url: string }
  | { kind: 'offline'; reason: string; daemon?: DaemonVerdict }

export interface HostEntry {
  id: HostId
  label: string
  connection: ConnectionState
  harness: HarnessState | null
  /** Shells this host offers for new terminal tabs. */
  shells: ShellOption[]
  /** Something the last connect found that the user should know (a daemon that had exited). */
  notice?: string
}

/** File previews and diffs opened from the right sidebar; they live only in this window. */
export interface EditorTab {
  id: string
  workspaceId: string
  kind: 'file' | 'diff'
  path: string
  staged: boolean
  createdAt: number
  /** Line to reveal when the editor opens (search results). */
  line?: number
  /** Unsaved edits; the tab shows a dot and closing asks first. */
  dirty?: boolean
  /** Diff between two commits (history, compare with base) instead of the index or working tree. */
  compare?: { base: string; head: string; label: string }
  /**
   * A new file not saved yet (docs/specs/new-untitled-file.md): `path` is its name, Untitled-N, and
   * nothing of it is on disk; its text lives in lib/untitled-files.ts.
   */
  untitled?: boolean
}


/** `plugin:<publisher.id>/<panelId>` names an enabled plugin's panel. */
export type RightSidebarTab =
  | 'explorer'
  | 'search'
  | 'source-control'
  | 'checks'
  | 'ports'
  | 'side-chat'
  | 'agent'
  | `plugin:${string}`

export interface StoreState {
  hosts: Record<HostId, HostEntry>
  sessions: Session[]
  terminals: HostedTerminal[]
  activeWorkspaceId: string | null
  /** Each workspace remembers its own active tab, as Orca's tab groups do. */
  activeSessionByWorkspace: Record<string, string>
  floating: { open: boolean; maximized: boolean }
  editorTabs: EditorTab[]
  rightSidebar: { open: boolean; tab: RightSidebarTab }
  /** WSL distros and SSH hosts to reconnect on startup. */
  rememberedHosts: HostId[]
  /** Sessions whose latest turn ended (or asked for approval) since the user last looked. */
  unread: Record<string, true>
  dashboardOpen: boolean
  /** How the workspaces shown together are split (lib/pane-tree); null for one. */
  paneTree: PaneNode | null
  /** Its panes in reading order, empty for one; activeWorkspaceId is the focused pane. */
  columns: string[]
  /** Workspaces open in a window of their own (lib/workspace-window), kept out of this window's view. */
  poppedOut: string[]
  /**
   * The "New thread" tab (components/QuickStart): whether the window shows it, and the workspace its
   * chat starts in when the person came from one that has nothing open (null starts a quick chat).
   */
  startTab: { open: boolean; workspaceId: string | null }
}

export type SessionTransition = { session: Session; from: SessionStatus; to: SessionStatus }
const transitionListeners = new Set<(t: SessionTransition) => void>()

/** Status changes the host reports, for notifications; fired after the store updates. */
export function onSessionTransition(listener: (t: SessionTransition) => void): () => void {
  transitionListeners.add(listener)
  return () => transitionListeners.delete(listener)
}

export const LOCAL_HOST: HostId = 'local'

const LAYOUT_KEY = 'zomfy.layout.v1'
type SavedLayout = Pick<
  StoreState,
  | 'activeWorkspaceId'
  | 'activeSessionByWorkspace'
  | 'floating'
  | 'editorTabs'
  | 'rightSidebar'
  | 'rememberedHosts'
  | 'paneTree'
  | 'startTab'
>

/** What layouts saved before the pane tree held. */
type LegacyLayout = { columns?: string[]; columnWidths?: Record<string, number> }

function readLayout(): Partial<SavedLayout> & LegacyLayout {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}')
  } catch {
    return {}
  }
}

const saved = readLayout()
// The main window has one set of tabs for every workspace, so it never splits by workspace; a
// layout saved while it did keeps only its tabs.
const initialTree =
  WINDOW_ROLE === 'main'
    ? null
    : saved.paneTree !== undefined
      ? readPaneTree(saved.paneTree)
      : panesFromColumns(saved.columns ?? [], saved.columnWidths)
/** Chats shown from the last session's snapshot until their host lists them again. */
const restoredSessions = new Set<string>()

/**
 * Each host this window shows, as it was when the window last closed, so the first frame already
 * has the sidebar, tabs and threads in place; connecting replaces it with what the host says now.
 */
function restoredHosts(hostIds: HostId[]): Pick<StoreState, 'hosts' | 'sessions'> {
  const hosts: StoreState['hosts'] = {}
  const sessions: Session[] = []
  for (const id of hostIds) {
    const harness = hostSnapshot(id)
    if (!harness || hosts[id]) continue
    const label = harness.host.id === id ? harness.host.label : hostLabel(id)
    hosts[id] = { id, label, connection: { kind: 'connecting' }, harness, shells: [] }
    for (const info of sessionsSnapshot(id)) {
      if (info.workspaceId === null) continue
      restoredSessions.add(info.id)
      sessions.push({ ...info, title: shownTitle(info.title), hostId: id, workspaceId: info.workspaceId, items: [], loaded: false })
    }
  }
  return { hosts, sessions: sessions.sort((a, b) => a.createdAt - b.createdAt) }
}

let state: StoreState = {
  ...restoredHosts([LOCAL_HOST, ...(saved.rememberedHosts ?? [])]),
  terminals: [],
  activeWorkspaceId: saved.activeWorkspaceId ?? null,
  activeSessionByWorkspace: saved.activeSessionByWorkspace ?? {},
  floating: saved.floating ?? { open: false, maximized: false },
  editorTabs: saved.editorTabs ?? [],
  rightSidebar: saved.rightSidebar ?? { open: true, tab: 'explorer' },
  rememberedHosts: saved.rememberedHosts ?? [],
  unread: {},
  dashboardOpen: false,
  paneTree: initialTree,
  columns: paneLeaves(initialTree),
  poppedOut: [],
  startTab: saved.startTab ?? { open: false, workspaceId: null }
}
/** The workspaces the window showed when it last closed, whose chats keep their tabs across the update to window tabs. */
const shownBefore = new Set([saved.activeWorkspaceId, ...paneLeaves(saved.paneTree !== undefined ? readPaneTree(saved.paneTree) : null)].filter(Boolean))
const listeners = new Set<() => void>()
let batchDepth = 0
let batchDirty = false

/** The last workspace in front, which the right sidebar keeps showing while none is (sidebarWorkspaceId). */
let lastActiveWorkspaceId: string | null = null

function set(next: StoreState): void {
  state = placeInColumns(next, state)
  if (state.activeWorkspaceId) lastActiveWorkspaceId = state.activeWorkspaceId
  if (batchDepth > 0) {
    batchDirty = true
    return
  }
  publish(next)
}

/** Applies many changes with one render and one layout save, e.g. a transcript replay. */
export function batchUpdates(apply: () => void): void {
  batchDepth++
  try {
    apply()
  } finally {
    batchDepth--
    if (batchDepth === 0 && batchDirty) {
      batchDirty = false
      publish(state)
    }
  }
}

/** The timer that ends the batch `batchUntilFrame` opened, while one is open. */
let frameBatch: ReturnType<typeof setTimeout> | null = null

/**
 * Applies a change at once but publishes it with the rest of the frame's: a streaming chat sends a
 * chunk at a time, and drawing each one would redraw every view of the store many times a frame.
 */
export function batchUntilFrame(apply: () => void): void {
  if (frameBatch === null) {
    batchDepth++
    frameBatch = setTimeout(() => {
      frameBatch = null
      batchDepth--
      if (batchDepth === 0 && batchDirty) {
        batchDirty = false
        publish(state)
      }
    }, 16)
  }
  apply()
}

/** The layout last written to storage, so a change elsewhere (a chat streaming) does not write it again. */
let savedLayout: SavedLayout | null = null

function publish(next: StoreState): void {
  for (const listener of listeners) listener()
  // Only the main window owns the saved layout; a pop-out's stale copy must not overwrite it.
  if (WINDOW_ROLE !== 'main') return
  try {
    // Which workspace and tab were open is a per-window convenience, as in Orca's session restore.
    const layout: SavedLayout = {
      activeWorkspaceId: next.activeWorkspaceId,
      activeSessionByWorkspace: next.activeSessionByWorkspace,
      floating: next.floating,
      editorTabs: next.editorTabs,
      rightSidebar: next.rightSidebar,
      rememberedHosts: next.rememberedHosts,
      paneTree: next.paneTree,
      startTab: next.startTab
    }
    const before = savedLayout
    if (before && (Object.keys(layout) as (keyof SavedLayout)[]).every((key) => layout[key] === before[key])) return
    savedLayout = layout
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout))
  } catch {
    // Storage can be unavailable; the layout then starts fresh next time.
  }
}

export function useStore<T>(select: (s: StoreState) => T): T {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => select(state)
  )
}

/** Calls `listener` after every change to the store; returns the unsubscribe. */
export function subscribeStore(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Resolves once `test` holds for the store, or false after `ms`. */
export function whenState(test: (s: StoreState) => boolean, ms: number): Promise<boolean> {
  if (test(state)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const listener = () => {
      if (!test(state)) return
      done(true)
    }
    const timer = setTimeout(() => done(false), ms)
    const done = (ok: boolean) => {
      clearTimeout(timer)
      listeners.delete(listener)
      resolve(ok)
    }
    listeners.add(listener)
  })
}

export function getState(): StoreState {
  return state
}

// ── Hosts ────────────────────────────────────────────────────────────────

export function upsertHost(id: HostId, change: Partial<HostEntry>): void {
  const current: HostEntry = state.hosts[id] ?? {
    id,
    label: hostLabel(id),
    connection: { kind: 'connecting' },
    harness: null,
    shells: []
  }
  set({ ...state, hosts: { ...state.hosts, [id]: { ...current, ...change } } })
}

export function hostLabel(id: HostId): string {
  if (id === LOCAL_HOST) return t('This computer')
  return id.replace(/^wsl:/, 'WSL: ').replace(/^ssh:/, 'SSH: ')
}

/** Drops a disconnected host and everything of its from this window; reconnecting brings it back. */
export function forgetHost(id: HostId): void {
  if (id === LOCAL_HOST) return
  const { [id]: gone, ...hosts } = state.hosts
  if (!gone) return
  forgetHostSnapshot(id)
  const workspaceIds = new Set(gone.harness?.workspaces.map((w) => w.id) ?? [])
  set({
    ...state,
    hosts,
    sessions: state.sessions.filter((s) => s.hostId !== id),
    terminals: state.terminals.filter((t) => t.hostId !== id),
    activeWorkspaceId: state.activeWorkspaceId && workspaceIds.has(state.activeWorkspaceId) ? null : state.activeWorkspaceId
  })
}

export function rememberHost(id: HostId, remember: boolean): void {
  const others = state.rememberedHosts.filter((h) => h !== id)
  set({ ...state, rememberedHosts: remember ? [...others, id] : others })
}

export function setHarnessState(hostId: HostId, harness: HarnessState): void {
  // An SSH daemon cannot tell it is remote and calls itself "This computer"; the client knows better.
  const label = harness.host.id === hostId ? harness.host.label : hostLabel(hostId)
  const hosts = { ...state.hosts, [hostId]: { ...state.hosts[hostId]!, label, harness } }
  saveHostSnapshot(hostId, harness)
  const known = new Set(Object.values(hosts).flatMap((h) => h.harness?.workspaces.map((w) => w.id) ?? []))
  // Until every host has listed its workspaces, an unknown one may belong to a host still connecting
  // (a WSL workspace at startup); once all have, it was deleted.
  const allListed = Object.values(hosts).every((h) => h.harness || h.connection.kind === 'offline')
  const keep = (id: string) => known.has(id) || !allListed
  const activeWorkspaceId = state.activeWorkspaceId && keep(state.activeWorkspaceId) ? state.activeWorkspaceId : null
  // Tabs of a deleted workspace go with it; their daemon sessions are left idle.
  const sessions = state.sessions.filter((s) => s.hostId !== hostId || known.has(s.workspaceId))
  const editorTabs = state.editorTabs.filter((t) => keep(t.workspaceId))
  set(withPanes({ ...state, hosts, activeWorkspaceId, sessions, editorTabs }, keepPanes(state.paneTree, keep)))
}

/** Every project, tagged with the host whose daemon owns it. */
export function allProjects(hosts: StoreState['hosts'] = state.hosts): HostedProject[] {
  return hostedProjects(hosts)
}

/** Every workspace; only this computer's floating workspace is used, so other hosts' are left out. */
export function allWorkspaces(s: Pick<StoreState, 'hosts'> = state): HostedWorkspace[] {
  return hostedWorkspaces(s.hosts, LOCAL_HOST)
}

export function findWorkspace(workspaceId: string): HostedWorkspace | null {
  return allWorkspaces().find((w) => w.id === workspaceId) ?? null
}

export function floatingWorkspaceId(s: StoreState = state): string | null {
  return s.hosts[LOCAL_HOST]?.harness?.floatingWorkspaceId ?? null
}

export function isFloating(workspaceId: string): boolean {
  return floatingWorkspaceId() === workspaceId
}

let focusPoppedOut: ((workspaceId: string) => void) | null = null

/** lib/workspace-window: selecting a workspace that has its own window brings that window forward. */
export function onPoppedOutSelect(handler: (workspaceId: string) => void): void {
  focusPoppedOut = handler
}

/** Whether a workspace's tabs are among the main window's, rather than the floating panel's or a pop-out window's. */
export function inWindowTabs(workspaceId: string, s: StoreState = state): boolean {
  return WINDOW_ROLE === 'main' && workspaceId !== floatingWorkspaceId(s) && !s.poppedOut.includes(workspaceId)
}

setTabScopeResolver((workspaceId) => (inWindowTabs(workspaceId) ? WINDOW_TABS : workspaceId))
if (WINDOW_ROLE === 'main') seedWindowLayout(saved.activeWorkspaceId ?? null)

/** The id of the "New thread" tab. */
export const START_TAB = 'start'

/** The workspace a tab of the window belongs to, for the kinds of tab this store knows. */
function workspaceOfKnownTab(tabId: string, s: StoreState = state): string | null {
  return (
    s.sessions.find((x) => x.id === tabId)?.workspaceId ??
    s.terminals.find((x) => x.id === tabId)?.workspaceId ??
    s.editorTabs.find((x) => x.id === tabId)?.workspaceId ??
    null
  )
}

/** The pane set (docs/specs/panes-as-workspaces.md) the tabs of workspace `id` belong to. */
function setOfWorkspace(id: string | null, s: StoreState): string | null {
  const w = id ? allWorkspaces(s).find((x) => x.id === id) : undefined
  return workspaceSet(w, w ? inWindowTabs(w.id, s) : false)
}

/**
 * The New thread tab's set: the workspace it came from, else the picked project's main checkout,
 * else the no-project set. `startProject` is the sidebar store's pick (a project key).
 */
export function startTabSetOf(s: StoreState, startProject: string | null): string | null {
  if (s.startTab.workspaceId) return startTabSet(setOfWorkspace(s.startTab.workspaceId, s), true, null)
  const project = startProject ? allProjects(s.hosts).find((p) => `${p.hostId}:${p.id}` === startProject) : undefined
  const primary = project ? allWorkspaces(s).find((w) => w.hostId === project.hostId && w.projectId === project.id && w.isPrimary) : undefined
  return startTabSet(undefined, project !== undefined, primary ? setOfWorkspace(primary.id, s) : null)
}

// A pane's set is a project's workspace, or the set of no project; browser tabs belong to every set
// (docs/specs/panes-as-workspaces.md).
setTabSetResolver((tabId) =>
  tabId === START_TAB ? startTabSetOf(state, getSidebarState().startProject) : setOfWorkspace(workspaceOfKnownTab(tabId), state)
)

/**
 * Brings a workspace to the front. In the main window that means one of its tabs: the one it last
 * had in front, else any it has open, else its latest chat; a workspace with nothing to show gets
 * the "New thread" tab, set to start the chat there.
 */
export function selectWorkspace(workspaceId: string): void {
  if (state.poppedOut.includes(workspaceId) && focusPoppedOut) return focusPoppedOut(workspaceId)
  if (!inWindowTabs(workspaceId)) return set({ ...state, activeWorkspaceId: workspaceId })
  const layout = layoutFor(WINDOW_TABS)
  const open = Object.values(layout.groups).flatMap((g) => g.tabOrder)
  const last = state.activeSessionByWorkspace[workspaceId]
  const tab = last && open.includes(last) ? last : open.find((id) => workspaceOfKnownTab(id) === workspaceId)
  if (tab) {
    return set(withTabFocus(state, workspaceId, tab))
  }
  // A chat of its own first; a workspace another chat made may hold only that chat's child.
  const live = state.sessions.filter((s) => s.workspaceId === workspaceId && !s.sideOf && !s.archived)
  const chat = live.findLast((s) => !s.parentId) ?? live.findLast((s) => s.origin !== 'workflow')
  if (chat) {
    return focusTab(workspaceId, chat.id)
  }
  openStartTab(workspaceId)
}

/** `tabId` in front of its workspace's tabs: in the window when they live there, taking the window's focus with it. */
function withTabFocus(s: StoreState, workspaceId: string | null, tabId: string): StoreState {
  const activeSessionByWorkspace = { ...s.activeSessionByWorkspace }
  if (workspaceId) activeSessionByWorkspace[workspaceId] = tabId
  if (workspaceId && !inWindowTabs(workspaceId, s)) return { ...s, activeSessionByWorkspace }
  if (WINDOW_ROLE !== 'main') return { ...s, activeSessionByWorkspace }
  activeSessionByWorkspace[WINDOW_TABS] = tabId
  return { ...s, activeSessionByWorkspace, activeWorkspaceId: workspaceId }
}

/** Shows the "New thread" tab in front; with `workspaceId`, its chat starts in that workspace. */
export function openStartTab(workspaceId: string | null = null): void {
  openWorkflows(null)
  set({ ...withTabFocus(state, null, START_TAB), startTab: { open: true, workspaceId }, dashboardOpen: false })
}

export function closeStartTab(): void {
  if (state.startTab.open) set({ ...state, startTab: { open: false, workspaceId: null } })
}

/** Where the "New thread" tab starts its chat: null for a quick chat. */
export function setStartWorkspace(workspaceId: string | null): void {
  set({ ...state, startTab: { ...state.startTab, workspaceId } })
}

/** The state with `tree` as its layout, `columns` listing its panes. */
function withPanes(next: StoreState, tree: PaneNode | null): StoreState {
  return { ...next, paneTree: tree, columns: paneLeaves(tree) }
}

/**
 * With panes showing, a newly active workspace takes over the focused pane (as an editor group
 * in VS Code) unless it already has a pane of its own.
 */
function placeInColumns(next: StoreState, prev: StoreState): StoreState {
  const active = next.activeWorkspaceId
  if (!next.paneTree || !active || next.columns.includes(active)) return next
  const at = prev.activeWorkspaceId && next.columns.includes(prev.activeWorkspaceId) ? prev.activeWorkspaceId : next.columns.at(-1)!
  return withPanes(next, replacePane(next.paneTree, at, active))
}

/** The layout to change: the panes showing, or the one workspace shown alone. */
function currentPanes(): PaneNode | null {
  return state.paneTree ?? (state.activeWorkspaceId ? { leaf: state.activeWorkspaceId } : null)
}

/** Shows `workspaceId` in a pane of its own at the right end, or focuses its pane. */
export function openInColumn(workspaceId: string): void {
  if (state.poppedOut.includes(workspaceId) || WINDOW_ROLE === 'main') return selectWorkspace(workspaceId)
  if (state.columns.includes(workspaceId)) return set({ ...state, activeWorkspaceId: workspaceId, dashboardOpen: false })
  const base = currentPanes()
  const tree = base && !(isLeaf(base) && base.leaf === workspaceId) ? appendPane(base, workspaceId) : null
  set(withPanes({ ...state, activeWorkspaceId: workspaceId, dashboardOpen: false }, keepPanes(tree, () => true)))
}

/** Puts `workspaceId` on `side` of the pane showing `target`, taking it from its old place if it had one. */
export function placePane(workspaceId: string, target: string, side: PaneSide): void {
  if (state.poppedOut.includes(workspaceId) || workspaceId === target || WINDOW_ROLE === 'main') return selectWorkspace(workspaceId)
  const base = currentPanes()
  if (!base) return selectWorkspace(workspaceId)
  const tree = paneLeaves(base).includes(workspaceId) ? movePane(base, workspaceId, target, side) : insertPane(base, target, workspaceId, side)
  set(withPanes({ ...state, activeWorkspaceId: workspaceId, dashboardOpen: false }, keepPanes(tree, () => true)))
}

/** Two panes trade places. */
export function swapPanePlaces(a: string, b: string): void {
  if (!state.paneTree || !state.columns.includes(a) || !state.columns.includes(b)) return
  set(withPanes({ ...state, activeWorkspaceId: a }, swapPanes(state.paneTree, a, b)))
}

export function closeColumn(workspaceId: string): void {
  const at = state.columns.indexOf(workspaceId)
  if (at === -1) return
  const tree = removePane(state.paneTree, workspaceId)
  const rest = state.columns.filter((id) => id !== workspaceId)
  const active = state.activeWorkspaceId === workspaceId ? (rest[Math.max(0, at - 1)] ?? null) : state.activeWorkspaceId
  set(withPanes({ ...state, activeWorkspaceId: active }, tree))
}

/** The split at `path` in the pane tree takes new relative sizes (its dividers were dragged). */
export function setPaneSizes(path: number[], sizes: number[]): void {
  if (state.paneTree) set(withPanes(state, resizePanes(state.paneTree, path, sizes)))
}

/** Takes a workspace out of this window's view while another window shows it. */
export function setPoppedOut(workspaceId: string, popped: boolean): void {
  const poppedOut = popped
    ? [...state.poppedOut.filter((id) => id !== workspaceId), workspaceId]
    : state.poppedOut.filter((id) => id !== workspaceId)
  if (!popped) return set({ ...state, poppedOut })
  const rest = state.columns.filter((id) => id !== workspaceId)
  const active =
    state.activeWorkspaceId === workspaceId
      ? (rest[Math.max(0, state.columns.indexOf(workspaceId) - 1)] ?? null)
      : state.activeWorkspaceId
  set(withPanes({ ...state, poppedOut, activeWorkspaceId: active }, removePane(state.paneTree, workspaceId)))
}

/** The quick start (components/QuickStart) in front: the window's "New thread" tab. */
export function showQuickStart(): void {
  if (WINDOW_ROLE === 'main') return openStartTab()
  set({ ...state, activeWorkspaceId: null, dashboardOpen: false })
}

// ── Sessions ─────────────────────────────────────────────────────────────

/** A chat's name as this window shows it: one that has not been named yet says so in the window's language. */
function shownTitle(title: string): string {
  if (title === NEW_CHAT_TITLE || title === LEGACY_NEW_CHAT_TITLE) return t('New thread')
  // A title made before the daemon spelled mentions out still shows them as sigil and label (mention-sigils.md).
  return mentionsToPlainText(title)
}

/** Applies one host's session list, keeping transcripts this window already has. */
export function mergeSessions(hostId: HostId, list: SessionInfo[]): void {
  saveSessionsSnapshot(hostId, list)
  // A chat restored from the snapshot changed while the window was closed, not just now: no
  // notification or unread mark for that.
  const previous = new Map(state.sessions.filter((s) => !(s.hostId === hostId && restoredSessions.has(s.id))).map((s) => [s.id, s]))
  const restoredItems = new Map(state.sessions.filter((s) => s.hostId === hostId && restoredSessions.has(s.id)).map((s) => [s.id, s]))
  for (const id of restoredItems.keys()) restoredSessions.delete(id)
  const sessions: Session[] = state.sessions.filter((s) => s.hostId !== hostId)
  const unread = { ...state.unread }
  const transitions: SessionTransition[] = []
  let activeWorkspaceId = state.activeWorkspaceId
  const activeSessionByWorkspace = { ...state.activeSessionByWorkspace }
  for (const info of list) {
    if (info.workspaceId === null) continue
    const old = previous.get(info.id)
    // A chat that moved to another workspace (its agent's move_chat) takes the view along when it was in front.
    if (old && old.workspaceId !== info.workspaceId) {
      if (activeSessionByWorkspace[old.workspaceId] === info.id) {
        delete activeSessionByWorkspace[old.workspaceId]
        activeSessionByWorkspace[info.workspaceId] = info.id
        if (activeWorkspaceId === old.workspaceId) activeWorkspaceId = info.workspaceId
      }
    }
    // A prompt this window sent is working before the host says so (lib/sends-in-flight).
    const turn = sendsInFlight.shown(info.id, { status: info.status, turnStartedAt: info.turnStartedAt })
    // A restored chat may have had its transcript loaded while it waited for this list.
    const kept = old ?? restoredItems.get(info.id)
    let items = kept?.items ?? []
    // The turn just ended: draw Orca's settled status line under it.
    if (old?.loaded && old.turnStartedAt !== null && turn.turnStartedAt === null) {
      const seconds = Math.max(1, Math.round((Date.now() - old.turnStartedAt) / 1000))
      items = [...items, { kind: 'notice', text: t('Worked for {seconds}s', { seconds }) }]
    }
    const session: Session = { ...info, ...turn, title: shownTitle(info.title), hostId, workspaceId: info.workspaceId, items, loaded: kept?.loaded ?? false }
    sessions.push(session)
    if (old && old.status !== session.status) {
      transitions.push({ session, from: old.status, to: session.status })
      // Orca marks a workspace unread when its agent finishes or asks, until the user looks. A
      // thread another thread started reports to that one instead (lib/child-threads).
      const changed = session.status === 'needs-you' || (old.status === 'working' && session.status !== 'working')
      if (changed && marksUnread(session, getSetting('notifyHelperThreads'))) {
        unread[info.id] = true
      }
    }
  }
  if (carriesOverOpenChats()) {
    const floating = floatingWorkspaceId()
    carryOverOpenChats(
      list.flatMap((s) => (s.workspaceId && !s.sideOf && !s.archived && (shownBefore.has(s.workspaceId) || s.workspaceId === floating) ? [s.id] : []))
    )
  }
  set({
    ...state,
    unread,
    activeWorkspaceId,
    activeSessionByWorkspace,
    sessions: sessions.sort((a, b) => a.createdAt - b.createdAt)
  })
  for (const t of transitions) for (const listener of transitionListeners) listener(t)
}

/** Adds a chat this window just started. With `focus` it gets a tab, in front; without, it only joins the sidebar. */
export function addSession(session: Session, focus = true): void {
  const next = { ...state, sessions: [...state.sessions.filter((s) => s.id !== session.id), { ...session, title: shownTitle(session.title) }] }
  // A side chat lives in its main chat's drawer and never has a tab.
  if (!focus || session.sideOf) return set(next)
  showChat(session.id)
  set(withTabFocus(next, session.workspaceId, session.id))
}

export function removeSession(sessionId: string): void {
  const session = state.sessions.find((s) => s.id === sessionId)
  if (!session) return
  const sessions = state.sessions.filter((s) => s.id !== sessionId)
  const activeSessionByWorkspace = { ...state.activeSessionByWorkspace }
  if (activeSessionByWorkspace[session.workspaceId] === sessionId) {
    const next = sessions.findLast((s) => s.workspaceId === session.workspaceId)
    if (next) activeSessionByWorkspace[session.workspaceId] = next.id
    else delete activeSessionByWorkspace[session.workspaceId]
  }
  set({ ...state, sessions, activeSessionByWorkspace })
}

const sendsInFlight = new SendsInFlight()

/** The window sent a prompt: the chat reads as working until the host reports its turn (lib/sends-in-flight). */
export function beginSend(id: string): symbol {
  const now = Date.now()
  const token = sendsInFlight.start(id, now)
  updateSession(id, (s) => ({ ...s, status: 'working', turnStartedAt: now }))
  return token
}

/**
 * The prompt's request settled. With `apply`, what the host last reported while it was in flight
 * takes effect now, as a status change; without, the caller puts the chat back itself.
 */
export function endSend(id: string, token: symbol, apply: boolean): void {
  const held = sendsInFlight.finish(id, token)
  const session = state.sessions.find((s) => s.id === id)
  if (!apply || !held || !session) return
  const next: Session = { ...session, ...held }
  set({ ...state, sessions: state.sessions.map((s) => (s.id === id ? next : s)) })
  if (session.status !== next.status) for (const listener of transitionListeners) listener({ session: next, from: session.status, to: next.status })
}

export function updateSession(id: string, change: (s: Session) => Session): void {
  set({ ...state, sessions: state.sessions.map((s) => (s.id === id ? change(s) : s)) })
}

/** Streams arrive as many small chunks; merge them into the trailing item of the same kind. */
export function appendText(id: string, kind: 'user' | 'agent' | 'thought', text: string): void {
  updateSession(id, (s) => {
    const last = s.items.at(-1)
    if (last?.kind === kind) {
      return { ...s, items: [...s.items.slice(0, -1), { kind, text: last.text + text }] }
    }
    return { ...s, items: [...s.items, { kind, text }] }
  })
}

export function upsertTool(
  id: string,
  toolId: string,
  patch: Partial<Extract<ThreadItem, { kind: 'tool' }>>
): void {
  updateSession(id, (s) => {
    const index = s.items.findIndex((item) => item.kind === 'tool' && item.id === toolId)
    if (index === -1) {
      const item: ThreadItem = {
        kind: 'tool',
        id: toolId,
        title: t('Tool'),
        toolKind: 'other',
        status: 'pending',
        input: null,
        output: '',
        ...patch
      }
      return { ...s, items: [...s.items, item] }
    }
    const items = s.items.slice()
    const current = items[index]
    if (current?.kind === 'tool') items[index] = { ...current, ...patch }
    return { ...s, items }
  })
}

/** A replay rebuilds the transcript; an approval asked before it (a workflow or automation turn) must survive it. */
export function markLoaded(id: string): void {
  updateSession(id, (s) => ({ ...s, loaded: true, items: s.items.filter((i) => i.kind === 'permission' && i.chosen === null) }))
}

/** Highest-priority status across a workspace's sessions, ordered like Orca's card overlay. */
export function workspaceStatus(sessions: Session[]): SessionStatus | 'none' {
  if (sessions.some((s) => s.status === 'needs-you')) return 'needs-you'
  if (sessions.some((s) => s.status === 'working')) return 'working'
  if (sessions.some((s) => s.status === 'error')) return 'error'
  return sessions.length > 0 ? 'idle' : 'none'
}

let sessionPickHandler: ((sessionId: string) => void) | null = null

/** A window that cannot show sessions itself (the dashboard pop-out) hands picks elsewhere. */
export function handleSessionPicks(handler: (sessionId: string) => void): void {
  sessionPickHandler = handler
}

/**
 * Opens a chat picked from the sidebar's list as an editor opens a file picked from its tree: in a
 * preview tab, which the next chat picked there takes the place of. A chat that already has a tab
 * just comes to the front, and a preview tab the person works in (selectSession, a sent message, a
 * move) stays for good.
 */
export function previewSession(sessionId: string): void {
  const session = state.sessions.find((s) => s.id === sessionId)
  if (sessionPickHandler || !session || session.sideOf || !inWindowTabs(session.workspaceId) || getTabLayoutState().open[sessionId]) {
    const preview = previewTabOf(WINDOW_TABS)
    selectSession(sessionId)
    // Coming back to the preview tab from the sidebar is still looking, not working in it.
    if (preview === sessionId) setPreviewTab(WINDOW_TABS, sessionId)
    return
  }
  const old = previewTabOf(WINDOW_TABS)
  const slot = old ? groupOfTab(layoutFor(WINDOW_TABS), old) : null
  showChat(sessionId)
  if (old && slot) {
    placeTab(WINDOW_TABS, sessionId, slot.id, slot.tabOrder.indexOf(old))
    removeTabsFromLayout(WINDOW_TABS, [old])
    hideChats([old])
  }
  focusTab(session.workspaceId, sessionId)
  setPreviewTab(WINDOW_TABS, sessionId)
  if (state.dashboardOpen) set({ ...state, dashboardOpen: false })
}

/** Focuses a session wherever it lives: its workspace in the main area, or the floating panel. Its tab stays. */
export function selectSession(sessionId: string): void {
  if (sessionPickHandler) return sessionPickHandler(sessionId)
  keepTab(sessionId)
  const session = state.sessions.find((s) => s.id === sessionId)
  // A side chat has no tab; it shows in its workspace's drawer, beside the chat it was opened from.
  if (session?.sideOf) {
    const main = state.sessions.find((s) => s.id === session.sideOf)
    if (main) focusTab(main.workspaceId, main.id)
    else selectWorkspace(session.workspaceId)
    setRightSidebar({ open: true, tab: 'side-chat' })
  } else if (session) {
    focusTab(session.workspaceId, sessionId)
  }
  if (state.dashboardOpen) set({ ...state, dashboardOpen: false })
}

// ── Terminals ────────────────────────────────────────────────────────────

/** Terminals being opened in the pull-down drawer, one token each, by workspace (workspace-tab-model). */
const drawerTerminalsDue = new Map<string, symbol[]>()

/** The next new terminal in `workspaceId` belongs to its drawer; the returned call withdraws that if none took it. */
export function expectDrawerTerminal(workspaceId: string): () => void {
  const token = Symbol('drawer terminal')
  drawerTerminalsDue.set(workspaceId, [...(drawerTerminalsDue.get(workspaceId) ?? []), token])
  return () => {
    const rest = (drawerTerminalsDue.get(workspaceId) ?? []).filter((t) => t !== token)
    if (rest.length > 0) drawerTerminalsDue.set(workspaceId, rest)
    else drawerTerminalsDue.delete(workspaceId)
  }
}

export function setTerminals(hostId: HostId, terminals: TerminalInfo[]): void {
  // A terminal opened for the drawer is marked as the drawer's before it is first drawn, so it never
  // shows in the tab strip, whichever comes first: the host's broadcast or the create reply.
  const known = new Set(state.terminals.map((t) => t.id))
  for (const terminal of terminals) {
    const [, ...rest] = drawerTerminalsDue.get(terminal.workspaceId) ?? []
    if (known.has(terminal.id) || !drawerTerminalsDue.has(terminal.workspaceId)) continue
    if (rest.length > 0) drawerTerminalsDue.set(terminal.workspaceId, rest)
    else drawerTerminalsDue.delete(terminal.workspaceId)
    setTabMeta(terminal.id, { drawer: true })
  }
  // A host resends its whole list whenever one terminal's title changes (an agent's spinner does
  // that many times a second): unchanged terminals keep their objects, and a list with no change
  // at all is not published, so tabs and views that show other terminals do not redraw.
  const before = new Map(state.terminals.map((t) => [t.id, t]))
  const next = [
    ...state.terminals.filter((t) => t.hostId !== hostId),
    ...terminals.map((t) => {
      const old = before.get(t.id)
      return old && old.hostId === hostId && sameTerminal(old, t) ? old : { ...t, hostId }
    })
  ]
  if (next.length === state.terminals.length && next.every((t, i) => t === state.terminals[i])) return
  set({ ...state, terminals: next })
}


/** Focuses a terminal tab, opening the floating panel when it lives there. */
export function selectTerminal(terminalId: string): void {
  const terminal = state.terminals.find((t) => t.id === terminalId)
  if (terminal) focusTab(terminal.workspaceId, terminalId)
}

// ── Editor tabs and layout ───────────────────────────────────────────────

/** Opens (or refocuses) a file preview or diff tab in its workspace. */
function findEditorTab(tab: Omit<EditorTab, 'id' | 'createdAt'>): EditorTab | undefined {
  return state.editorTabs.find(
    (t) =>
      t.workspaceId === tab.workspaceId &&
      t.kind === tab.kind &&
      t.path === tab.path &&
      t.staged === tab.staged &&
      Boolean(t.untitled) === Boolean(tab.untitled) &&
      t.compare?.base === tab.compare?.base &&
      t.compare?.head === tab.compare?.head
  )
}

/**
 * Opens a file picked in the explorer as VS Code does: in a preview tab, which the next file picked
 * there takes the place of. A file that already has a tab just comes to the front, and a preview tab
 * the person keeps (a double click, an edit, a move) stays for good.
 */
export function previewEditorFile(workspaceId: string, path: string): void {
  previewEditorTab({ workspaceId, kind: 'file', path, staged: false })
}

/** The same for any editor tab: a search hit, a change's diff. */
export function previewEditorTab(spec: Omit<EditorTab, 'id' | 'createdAt'>): void {
  const { workspaceId } = spec
  if (findEditorTab(spec)) return openEditorTab(spec)
  const oldId = previewTabOf(workspaceId)
  const old = oldId ? state.editorTabs.find((t) => t.id === oldId && !t.dirty) : undefined
  const slot = old ? groupOfTab(layoutFor(workspaceId), old.id) : null
  openEditorTab(spec)
  const opened = findEditorTab(spec)
  if (!opened) return
  if (old && slot) {
    placeTab(workspaceId, opened.id, slot.id, slot.tabOrder.indexOf(old.id))
    removeTabsFromLayout(workspaceId, [old.id])
    closeEditorTab(old.id)
  }
  setPreviewTab(workspaceId, opened.id)
}

/** A double click on what opened a preview tab keeps that tab. */
export function keepEditorTab(spec: Omit<EditorTab, 'id' | 'createdAt'>): void {
  const tab = findEditorTab(spec)
  if (tab) keepTab(tab.id)
}

export function openEditorTab(tab: Omit<EditorTab, 'id' | 'createdAt'>): void {
  const existing = findEditorTab(tab)
  const target = existing
    ? { ...existing, ...(tab.line !== undefined ? { line: tab.line } : {}) }
    : { ...tab, id: `${tab.kind}:${crypto.randomUUID()}`, createdAt: Date.now() }
  const editorTabs = existing ? state.editorTabs.map((t) => (t.id === target.id ? target : t)) : [...state.editorTabs, target]
  set(withTabFocus({ ...state, editorTabs }, tab.workspaceId, target.id))
}

/** "+" › File: a new untitled tab in `workspaceId`, named Untitled-N, in front. Returns its id. */
export function openUntitledEditor(workspaceId: string): string {
  const name = nextUntitledName(state.editorTabs.filter((t) => t.untitled).map((t) => t.path))
  openEditorTab({ workspaceId, kind: 'file', path: name, staged: false, untitled: true })
  const opened = findEditorTab({ workspaceId, kind: 'file', path: name, staged: false, untitled: true })!
  keepTab(opened.id)
  return opened.id
}

/** An untitled tab saved at `path`: the same tab, now that file's ordinary one. */
export function becomeSavedFile(id: string, path: string): void {
  set({
    ...state,
    editorTabs: state.editorTabs.map((t) => {
      if (t.id !== id) return t
      const { untitled: _untitled, ...rest } = t
      return { ...rest, path, dirty: false }
    })
  })
}

export function setEditorDirty(id: string, dirty: boolean): void {
  // An edited file's preview tab stays, as in VS Code.
  if (dirty) keepTab(id)
  if (state.editorTabs.find((t) => t.id === id)?.dirty === dirty) return
  set({ ...state, editorTabs: state.editorTabs.map((t) => (t.id === id ? { ...t, dirty } : t)) })
}

export function closeEditorTab(id: string): void {
  set({ ...state, editorTabs: state.editorTabs.filter((t) => t.id !== id) })
}

/** Follows a file or folder the explorer renamed or moved, so its open tabs keep working. */
export function moveEditorTabs(workspaceId: string, from: string, to: string): void {
  const moved = (path: string) => path === from || path.startsWith(`${from}/`)
  if (!state.editorTabs.some((t) => t.workspaceId === workspaceId && moved(t.path))) return
  set({
    ...state,
    editorTabs: state.editorTabs.map((t) =>
      t.workspaceId === workspaceId && moved(t.path) ? { ...t, path: to + t.path.slice(from.length) } : t
    )
  })
}

/**
 * Puts a tab in front of the tabs it lives among. `workspaceId` is the tab's own workspace (null
 * for the "New thread" tab, which has none); among the window's tabs that also makes it the active one.
 */
export function selectTab(workspaceId: string | null, tabId: string): void {
  const next = withTabFocus(state, workspaceId, tabId)
  if (
    next.activeWorkspaceId === state.activeWorkspaceId &&
    next.activeSessionByWorkspace[WINDOW_TABS] === state.activeSessionByWorkspace[WINDOW_TABS] &&
    (!workspaceId || state.activeSessionByWorkspace[workspaceId] === tabId)
  ) {
    return
  }
  set(next)
}

function focusTab(workspaceId: string, tabId: string): void {
  if (state.sessions.some((s) => s.id === tabId)) showChat(tabId)
  // A chat or terminal picked anywhere (sidebar, inbox, a card) must not stay hidden behind the Workflows page.
  openWorkflows(null)
  const focused = withTabFocus(state, workspaceId, tabId)
  if (isFloating(workspaceId)) return set({ ...focused, floating: { ...state.floating, open: true } })
  set(focused)
  // Its tabs are in a window of its own, which comes forward.
  if (state.poppedOut.includes(workspaceId)) focusPoppedOut?.(workspaceId)
}

/** The panel id (components/tab-layout/workspace-panels.tsx) of what a right sidebar tab showed. */
function panelOf(tab: RightSidebarTab): string {
  return tab.startsWith('plugin:') ? `plugin:${tab}` : `panel:${tab}`
}

/**
 * The right sidebar is each split pane's own (stores/pane-sidebar-store, docs/specs/pane-sidebars.md),
 * so this shows (with `tab`) or hides the focused pane's.
 */
export function setRightSidebar(change: Partial<StoreState['rightSidebar']>): void {
  set({ ...state, rightSidebar: { ...state.rightSidebar, ...change } })
  const key = focusedPaneSidebarKey()
  if (change.open === false) hidePaneSidebar(key)
  else showPaneSidebar(key, change.tab ? panelOf(change.tab) : undefined)
}

/** The sidebar of the pane being worked in, in this window's tabs: the main window's, or a pop-out's. */
export function focusedPaneSidebarKey(): string {
  const scope = WINDOW_WORKSPACE_ID ? tabScope(WINDOW_WORKSPACE_ID) : WINDOW_TABS
  return paneSidebarKey(scope, layoutFor(scope).focusedGroupId)
}

/** Where the "New thread" tab's chat starts: the workspace it was opened from, else the main checkout of the project picked there. */
function startTabWorkspaceId(s: StoreState, startProject: string | null, live: (id: string | null) => id is string): string | null {
  if (live(s.startTab.workspaceId)) return s.startTab.workspaceId
  const folder = allWorkspaces(s).find((w) => w.isPrimary && `${w.hostId}:${w.projectId}` === startProject)?.id ?? null
  return live(folder) ? folder : null
}

function liveInWindow(s: StoreState): (id: string | null) => id is string {
  return (id): id is string => id !== null && inWindowTabs(id, s) && allWorkspaces(s).some((w) => w.id === id)
}

/**
 * The workspace the right sidebar shows: the one in front. With the "New thread" tab in front, the
 * one its chat starts in (startTabWorkspaceId), else none, for a quick thread has no project yet.
 * With no tab in front at all, the one last in front, so closing the last tab does not take it away.
 */
export function sidebarWorkspaceId(s: StoreState = state, startProject: string | null = getSidebarState().startProject): string | null {
  const live = liveInWindow(s)
  if (live(s.activeWorkspaceId)) return s.activeWorkspaceId
  if (s.startTab.open && s.activeSessionByWorkspace[WINDOW_TABS] === START_TAB) return startTabWorkspaceId(s, startProject, live)
  return live(lastActiveWorkspaceId) ? lastActiveWorkspaceId : null
}

/** sidebarWorkspaceId, re-rendering also when the "New thread" tab's project changes. */
export function useSidebarWorkspaceId(): string | null {
  const startProject = useSidebarStore((s) => s.startProject)
  return useStore((s) => sidebarWorkspaceId(s, startProject))
}

/**
 * The workspace one pane's sidebar shows. A pop-out window's or the floating panel's tabs are one
 * workspace's. Among the window's, the workspace of the pane's front tab (`front`: its workspace,
 * 'start' for the "New thread" tab, null for no tab); with none in front, sidebarWorkspaceId's.
 */
export function paneSidebarWorkspaceId(
  scope: string,
  front: string | 'start' | null,
  s: StoreState = state,
  startProject: string | null = getSidebarState().startProject
): string | null {
  if (scope !== WINDOW_TABS) return allWorkspaces(s).some((w) => w.id === scope) ? scope : null
  const live = liveInWindow(s)
  if (front === 'start') return startTabWorkspaceId(s, startProject, live)
  if (front !== null) return live(front) ? front : null
  return sidebarWorkspaceId(s, startProject)
}

/** paneSidebarWorkspaceId as a hook: a string, so the pane redraws only when it changes. */
export function usePaneSidebarWorkspaceId(scope: string, front: string | 'start' | null): string | null {
  const startProject = useSidebarStore((s) => (front === 'start' || front === null ? s.startProject : null))
  return useStore((s) => paneSidebarWorkspaceId(scope, front, s, startProject))
}

/** The focused pane's sidebar on `tab`, or closed when it already shows that (or, without `tab`, anything). */
export function toggleActivePaneSidebar(tab?: RightSidebarTab): void {
  togglePaneSidebar(focusedPaneSidebarKey(), tab ? panelOf(tab) : undefined)
}

export function markSeen(sessionId: string): void {
  if (!state.unread[sessionId]) return
  const { [sessionId]: _seen, ...unread } = state.unread
  set({ ...state, unread })
}

export function setDashboardOpen(open: boolean): void {
  set({ ...state, dashboardOpen: open })
}

export function setFloating(change: Partial<StoreState['floating']>): void {
  set({ ...state, floating: { ...state.floating, ...change } })
}

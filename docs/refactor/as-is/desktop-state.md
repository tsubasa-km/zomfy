---
type: Research
title: "Desktop as-is: client state"
description: "Every piece of client state in the desktop app: each store and module-level state, who writes and reads it, which daemon notifications change it, whether it is a daemon fact, UI state, persisted or derived, and where state has several writers, two homes or a single feature's data in the central store."
status: draft
tags: [architecture, refactoring, desktop, state]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T04:40:00Z" }
---

# Desktop client state (as-is)

Measured at `21a5399`. Counts of "files" are files of `apps/desktop/src` without tests. Readers and
writers are counted from named import specifiers (who imports which function) and from field access
patterns (`s.field`, `state.field`, `getState().field`) in the importing files; a count is a number
of files, not of call sites, unless it says "call sites". Graph numbers come from
[desktop-measurements.md](desktop-measurements.md); the areas named here are those of
[desktop-components.md](desktop-components.md).

Kinds used in the tables:

| Kind | Meaning |
|---|---|
| **Fact** | Comes from a daemon (a notification or a request's reply); the daemon owns it |
| **UI** | Exists only in this window (what is open, focused, typed) |
| **Persisted** | Written to `localStorage` (key given) and read back at start |
| **Derived** | Could be computed from other state but is stored |
| **Cache** | A copy of a daemon fact kept for first paint or between polls |

# Findings at a glance

| # | Finding | Evidence |
|---|---|---|
| S1 | `session-store.ts` holds daemon facts, transcripts, layout and ten single-feature concerns in one object | 15 fields, 69 exports, 13 module-level mutable bindings; 244 importers (170 at runtime) |
| S2 | Transcripts live inside the session list, so a streamed chunk replaces `sessions` | 13 files subscribe with `useStore((s) => s.sessions)`; chunks are batched per 16 ms frame (`batchUntilFrame`) to limit redraws |
| S3 | A session's `status` has seven write sites in three files besides the daemon's list | `beginSend`, `endSend` (`session-store.ts`); `sendPrompt` (2 reverts), `requestPermission` (`daemon-connection.ts`); `resumeTurn` (set and revert, `chat-actions.ts`) |
| S4 | The same fact is stored in two or three places in eight cases | Front tab; right sidebar; split trees (3 models); open page (8 flags in 6 stores); "seen"; project identity (3 shapes); daemon snapshots in `localStorage`; workflow runs (6 writers) |
| S5 | Stores import stores and the transport | 16 runtime store→store edges, 11 type-only; 15 stores import `daemon-connection.ts`, which imports 8 stores to deliver notifications (cycle 2, 13 modules) |
| S6 | Derived data is stored | `columns` = `paneLeaves(paneTree)`; translated `title`; synthetic "Worked for Ns" transcript items; `unread`; hidden `lastActiveWorkspaceId`; one-page-at-a-time enforced by an effect |
| S7 | One dead persisted field | `rightSidebar` is written by `setRightSidebar` (6 files) and saved in `zomfy.layout.v1`, read by 0 files outside `session-store.ts` |
| S8 | Three store mechanisms, none of them a library | hand-written in `session-store.ts`; `createExternalStore` (49 instances in 44 files); hand-wired `useSyncExternalStore` in 24 files. No zustand or other state library is used |
| S9 | 31 `localStorage` keys (or key families) in 30 files, each store saving itself | list under [Persistence](#persistence) |

# Store mechanisms

| Mechanism | Where | Count |
|---|---|---|
| Hand-written store: module `let state`, `set`, listeners, batching (`batchUpdates`, `batchUntilFrame`), `useStore(selector)` | `session-store.ts` | 1 |
| `createExternalStore<T>(initial, onChange?)` from `stores/external-store.ts` (32 lines: `get`, `set`, `update`, `subscribe`, `use(select)`) | 31 files in `stores/`, 13 elsewhere | 49 instances in 44 files |
| Hand-wired `useSyncExternalStore` with a module `Set` of listeners | `chat-store.ts`, `sidebar-store.ts`, `tab-layout-store.ts`, `terminal-pane-store.ts`, `browser-tab-store.ts`, `chat-actions.ts`, `lib/chat-agents.ts`, `lib/chat-list.ts`, `lib/detected-agents.ts`, `lib/host-lists.ts`, `lib/quick-commands.ts`, `keybindings/keybinding-registry.ts`, `plugins/plugin-registry.ts`, … | 24 files |
| Module-level mutable bindings (`let`, top-level `new Map/Set`) | top: `session-store.ts` 13, `daemon-connection.ts` 11, `stores/project-catalog-store.ts` 8, `lib/native-file-drop.ts` 6, `lib/lsp/lsp-{providers,documents}.ts` 6 each | 40+ files |

`setInterval` appears at 24 call sites; several stores poll the daemon instead of receiving a
notification (hosting reviews and checks: 3 timers in `stores/hosting-store.ts`; usage limits:
`stores/usage-limits-store.ts`).

# session-store.ts

`apps/desktop/src/session-store.ts`, 1,161 lines, 73 commits in 60 days, fan-in 244 (74 type-only),
fan-out 15. State is one `StoreState` object replaced on every change (`set` at line 299);
`publish` writes the layout part to `localStorage` key `zomfy.layout.v1` from the main window only.

## Fields

| Field | Kind | Writers (function → calling files) | Readers (files) | Daemon events |
|---|---|---|---|---|
| `hosts` (`label`, `connection`, `harness: HarnessState`, `shells`, `notice`) | Fact; Cache in `zomfy.host-snapshots.v1` (`lib/host-snapshots.ts`); `label` Derived | `upsertHost`, `forgetHost` → `daemon-connection.ts`; `setHarnessState` → `daemon-connection.ts`, `components/settings/RelaySetupDialog.tsx`, `lib/project-add-completion.ts` | 75 read `s.hosts`; plus `allWorkspaces` 64, `allProjects` 32, `findWorkspace` 16 | `_harness/state/changed`; replies to `stateGet`, `shellsList`; connection open/close |
| `sessions[]` (`SessionInfo` + `hostId`, `workspaceId`) | Fact; Cache in `zomfy.session-snapshots.v1` | `mergeSessions` → `daemon-connection.ts`; `addSession` → `daemon-connection.ts`, `chat-actions.ts`, `side-chat-actions.ts`; `removeSession` → `daemon-connection.ts`; `updateSession` → 33 call sites in `chat-actions.ts` (11), `daemon-connection.ts` (7), `chat-transcript.ts` (5), `session-store.ts` (5), `chat-rename-archive.ts` (4), `chat-seen.ts` (1) | 50 read `s.sessions`; 13 subscribe to the whole array | `_harness/sessions/changed`; reply to `sessionsList`, `sessionCreate`, `sessionFork`, `sessionResume` |
| `sessions[].items` (transcript) | Fact (rebuilt from `session/update`), plus window-made items | `appendText`, `upsertTool` → `chat-transcript.ts`; `markLoaded` → `daemon-connection.ts`; notices appended by `chat-actions.ts` (9 functions), `daemon-connection.ts` (3), `mergeSessions` ("Worked for Ns") | through `ThreadView.tsx` and `native-chat/` | `session/update` (live, and replayed by `session/load`) |
| `sessions[].loaded` | UI | `markLoaded`, `addSession` | `daemon-connection.ts`, `TabGroupPane.tsx` | — |
| `sessions[].status`, `turnStartedAt` | Fact with optimistic overlay | `mergeSessions` (via `SendsInFlight`), `beginSend`, `endSend`, `daemon-connection.sendPrompt` (2 reverts), `daemon-connection.requestPermission` (`needs-you`), `chat-actions.resumeTurn` (set and revert) | via `sessions` | `_harness/sessions/changed` |
| `sessions[].title` | Fact stored translated (Derived) | `mergeSessions`/`addSession` store `shownTitle(title)` (i18n `t('New thread')`); `chat-rename-archive.ts` optimistic | via `sessions` | `_harness/sessions/changed` |
| `sessions[].options`, `agentState`, `seenAt` | Fact with optimistic overlay | `chat-actions.setSessionOptions`, `setAgentOption`; `chat-seen.noteChatSeen` | via `sessions` | `_harness/sessions/changed` |
| `terminals[]` | Fact | `setTerminals` → 9 call sites in 4 files: `daemon-connection.ts` (6: broadcast, initial sync, `createTerminal`, `continueChatInTerminal`, `openClaudeSignIn`, `closeTerminal`), `lib/hosting-accounts.ts`, `lib/ssh-connections.ts`, `lib/terminal-command-run.ts` | 16 | `_harness/terminals/changed`; reply to `terminalsList`, `terminalCreate` |
| `activeWorkspaceId` | UI; Persisted (`zomfy.layout.v1`) | 12 functions inside the store: `selectWorkspace`, `withTabFocus`, `mergeSessions` (a chat moved), `setHarnessState` (workspace deleted), `forgetHost`, `openInColumn`, `placePane`, `swapPanePlaces`, `closeColumn`, `setPoppedOut`, `showQuickStart`, `placeInColumns` | 25 | indirectly: `sessions/changed`, `state/changed` |
| `activeSessionByWorkspace` (incl. key `WINDOW_TABS`) | UI; Persisted | `withTabFocus` (from `selectTab` 4 files, `openEditorTab` 19, `selectSession` 15, `selectWorkspace` 18, …), `mergeSessions`, `removeSession` | 14 | `sessions/changed` (a moved chat) |
| `floating` (`open`, `maximized`) | UI; Persisted | `setFloating` → 4 files; `focusTab` | 5 | — |
| `editorTabs[]` | UI; Persisted | `openEditorTab` 19 files, `previewEditorTab` 2, `previewEditorFile` 1, `keepEditorTab` 1, `openUntitledEditor` 1, `becomeSavedFile` 1, `setEditorDirty` 3, `closeEditorTab` 2, `moveEditorTabs` 2; pruned by `setHarnessState` | 11 | `state/changed` (deleted workspace) |
| `rightSidebar` (`open`, `tab`) | UI; Persisted; **dead** | `setRightSidebar` → 6 files | **0** outside the store | — |
| `rememberedHosts` | Persisted (a setting) | `rememberHost` → `daemon-connection.ts` | 2 | connect / disconnect |
| `unread` | Derived (from status transitions) | `mergeSessions` (needs-you, or working → other), `markSeen` → 3 files | 7 | `sessions/changed` |
| `dashboardOpen` | UI | `setDashboardOpen` → 12 files; `openStartTab`, `openInColumn`, `placePane`, `previewSession`, `selectSession`, `showQuickStart` | 8 | — |
| `paneTree` | UI; Persisted; used only when `WINDOW_ROLE !== 'main'` (line 244) | `openInColumn`, `placePane`, `swapPanePlaces`, `closeColumn`, `setPaneSizes`, `setPoppedOut`, `setHarnessState`, `placeInColumns` | 0 outside the store | — |
| `columns` | Derived: always `paneLeaves(paneTree)` (`withPanes`, line 590) | same as `paneTree` | 2 (`components/pane-drop.ts`, `lib/workspace-window.ts`) | — |
| `poppedOut` | UI | `setPoppedOut` → `lib/workspace-window.ts` | 3 | — |
| `startTab` (`open`, `workspaceId`) | UI; Persisted | `openStartTab` 5 files, `closeStartTab` 2, `setStartWorkspace` 1 | 2, plus `START_TAB` 5 | — |

## Module-level state in session-store.ts

| Binding | Holds | Kind |
|---|---|---|
| `saved` | layout read from `zomfy.layout.v1` at import | Persisted |
| `restoredSessions` (Set) | chats shown from the snapshot until their host lists them | UI |
| `shownBefore` (Set) | workspaces shown at last close, for carrying chats into window tabs | UI (migration) |
| `listeners`, `transitionListeners` (Sets) | subscribers; status-transition listeners (`onSessionTransition`, used by 4 files) | — |
| `batchDepth`, `batchDirty`, `frameBatch` | batching state | — |
| `savedLayout` | the last layout written, to skip identical writes | Cache |
| `lastActiveWorkspaceId` | the last workspace in front; read by `sidebarWorkspaceId` | Derived, hidden from subscribers |
| `focusPoppedOut`, `sessionPickHandler` | callbacks installed by `lib/workspace-window.ts` and `components/DashboardWindow.tsx` | inversion hooks |
| `sendsInFlight` (`lib/sends-in-flight.ts`) | prompts sent but not yet reported working | UI overlay on a Fact |
| `drawerTerminalsDue` (Map) | terminals expected to open in the drawer | UI (drawer feature) |

On import, the module also calls `setTabScopeResolver`, `setTabSetResolver` and `seedWindowLayout` in
`stores/tab-layout-store.ts` (lines 501–538): the tab store's notion of scope and set is defined by
the session store at load time.

## Who uses what of session-store.ts

69 exports. Files importing each (top and notable):

| Export | Files | Export | Files |
|---|---|---|---|
| `useStore` | 98 | `getState` | 70 |
| `allWorkspaces` | 64 | `LOCAL_HOST` | 44 |
| `allProjects` | 32 | `openEditorTab` | 19 |
| `selectWorkspace` | 18 | `findWorkspace` | 16 |
| `selectSession` | 15 | `setDashboardOpen` | 12 |
| `floatingWorkspaceId` | 9 | `hostLabel`, `selectTerminal`, `setRightSidebar` | 6 each |
| `updateSession` | 5 | `onSessionTransition`, `workspaceStatus`, `setTerminals`, `selectTab`, `setFloating` | 4 each |
| `upsertHost`, `forgetHost`, `rememberHost`, `mergeSessions`, `removeSession`, `beginSend`, `endSend`, `markLoaded`, `batchUpdates`, `batchUntilFrame` | 1 each (`daemon-connection.ts`) | `closeColumn`, `setPaneSizes`, `focusedPaneSidebarKey`, `useSidebarWorkspaceId`, `paneSidebarWorkspaceId` | 0 outside the store |

74 files import only types (`HostId`, `Session`, `ChatImage`, `HostedWorkspace`, …). `getState`
in 70 files means 70 files read the whole state imperatively, outside React.

## What in session-store.ts belongs to one feature

| Feature | Fields | Exports | Users |
|---|---|---|---|
| Editor tabs | `editorTabs` | `previewEditorFile`, `previewEditorTab`, `keepEditorTab`, `openEditorTab`, `openUntitledEditor`, `becomeSavedFile`, `setEditorDirty`, `closeEditorTab`, `moveEditorTabs` (9) | editor and files area |
| Workspace panes and pop-out windows | `paneTree`, `columns`, `poppedOut` | `openInColumn`, `placePane`, `swapPanePlaces`, `closeColumn`, `setPaneSizes`, `setPoppedOut`, `onPoppedOutSelect` (7) | `lib/workspace-window.ts`, `components/pane-drop.ts` |
| "New thread" tab | `startTab` | `START_TAB`, `openStartTab`, `closeStartTab`, `setStartWorkspace`, `startTabSetOf`, `showQuickStart` (6) | `QuickStart.tsx`, tab layout |
| Pane sidebars | `rightSidebar` (dead) | `setRightSidebar`, `focusedPaneSidebarKey`, `sidebarWorkspaceId`, `useSidebarWorkspaceId`, `paneSidebarWorkspaceId`, `usePaneSidebarWorkspaceId`, `toggleActivePaneSidebar` (7) | `TabGroupPane.tsx`, right sidebar |
| Floating panel | `floating` | `setFloating`, `isFloating`, `floatingWorkspaceId` (3) | `FloatingWorkspace.tsx`, status bar |
| Dashboard page / window | `dashboardOpen` | `setDashboardOpen`, `handleSessionPicks` (2) | app shell |
| Unread marks | `unread` | `markSeen` | sidebar, inbox |
| Chat send | (`sendsInFlight`) | `beginSend`, `endSend` | `daemon-connection.ts` |
| Drawer terminals | (`drawerTerminalsDue`) | `expectDrawerTerminal` | `workspace-tab-model.ts` |
| Sidebar presentation | — | `workspaceStatus`, `hostLabel` | sidebar, palette |

About 45 of the 69 exports serve one feature; the rest (hosts, sessions, terminals, subscription,
`selectWorkspace`/`selectSession`/`selectTab`) are the shared core.

# Other stores

Readers = files importing the store (all of its exports). Persisted keys are `localStorage`.

| Store | State | Kind | Persisted | Writers → files | Readers | Daemon events | Imports stores / transport |
|---|---|---|---|---|---|---|---|
| `stores/settings-store.ts` | `AppSettings`, 120 fields (terminal 20, chat 10, notify 8, editor 8, …) | Persisted settings | `zomfy.settings.v1` | `setSetting` 24 files, `resetAllSettings` 1 | 59 (`useSetting` 37, `getSetting` 21) | — | — |
| `stores/tab-layout-store.ts` | `layouts` (split tree + groups per scope), `meta`, `open`, `closed`, `preview` | UI | `zomfy.tab-layout.v1` (`layouts`, `meta`, `open`) | 28 exported writers; `session-store.ts`, `workspace-tab-model.ts`, `tab-group-commands.ts`, `WorkspaceTabs.tsx`, `chat-rename-archive.ts`, `SessionRow.tsx`, `QuickStart.tsx`, … | 26 | — | resolvers injected by `session-store.ts` |
| `stores/sidebar-store.ts` | filters, card layout, collapsed/expanded/pinned lists, `projectOrder`, `startProject`, selection, `boardOpen`, `summaries`, `sizes`, `dropTarget` | UI; `summaries`, `sizes` are Facts (Cache) | `zomfy.sidebar.v1` (9 fields) | `setBoardOpen` 7, `setStartProject` 5, `setSummaries`/`setSizes` ← `components/sidebar/use-workspace-summaries.ts` (polls `workspaceSummaries`, `workspaceSizes`) | 21 | none (polled) | `list-selection.ts`; read by `session-store.ts` (`getSidebarState`) |
| `stores/app-overlay-store.ts` | settings open/section, quick open, palette, skills, projects, onboarding, tour | UI | — | `openSettings` 9, `closeSettings` 7, `setSkillsPageOpen` 7, `setCommandPalette` 4, … | 28 | — | — |
| `stores/project-catalog-store.ts` | `CatalogProject[]`, plus 8 module bindings (`pinned`, `reported`, `remotes`, `readingRemotes`, `joining`, `joinAgain`, `seenHosts`, `subscribed`) | Fact (local daemon) | `zomfy.catalogRemoteMatched` | `setProjectCatalog` ← `daemon-connection.ts`; `renameProject`, `placeInProject`, `detachFromProject` | 18 | `_harness/projectCatalog/changed` (local host only) | `session-store.ts` (subscribes to every change), `daemon-connection.ts` |
| `stores/bots-store.ts` | bots, connector status, access requests, notices, `pageOpen`, selection | Fact + UI | — | `applyBotsNotification` ← 4 notifications; 13 action functions | 17 | `_harness/bots/{changed, connectorStatusChanged, accessRequestsChanged, noticesChanged}` | `session-store.ts`, `daemon-connection.ts` |
| `stores/workflow-runs-store.ts` | runs by id | Fact | — | `upsertWorkflowRun` ← 5 files: `lib/run-interruptions.ts` (notification and resume reply), `NativeChatComposer.tsx`, `NewTabDialogs.tsx`, `WorkflowRunMerge.tsx`, `WorkflowsPage.tsx`; `loadWorkflowRuns` 7 | 17 | `_harness/workflowRuns/changed` | `daemon-connection.ts` |
| `stores/workflows-store.ts` | the project whose Workflows page fills the main area | UI | — | `openWorkflows` 15 files (incl. `session-store.ts`) | 17 | — | — |
| `stores/workflow-experiments-store.ts` | experiments by id | Fact | — | `upsertWorkflowExperiment` ← `daemon-connection.ts`, `WorkflowCompareDialog.tsx` | 4 | `_harness/workflowExperiments/changed` | `daemon-connection.ts` |
| `stores/workflow-agents-store.ts` | agent profiles per host | Fact | — | load, save, remove | 2 | none (requested) | `daemon-connection.ts` |
| `stores/chat-store.ts` | per chat: `draft`, `draftImages`, `queue`, `queuePaused`, `queuePauseReason`, `usage`; per workspace: `catalogs`, `mentionFiles` | UI; `usage` is a Fact; `catalogs`, `mentionFiles` Cache | — | `patchChatSession` 6 files (`chat-actions.ts`, `chat-transcript.ts` for `usage`, `use-native-chat-composer.ts`, `QuickStart.tsx`, …); `setCatalog`, `setMentionFiles` ← `chat-actions.ts` | 13 | `session/update` (`usage_update`) | — |
| `stores/inbox-store.ts` | `open`, `todos` | UI + Fact | — | `setTodos` ← `daemon-connection.ts`; `addTodo` 3 files (incl. `manager-tool-runner.ts`), `setTodoDone`, `removeTodo` | 6 | `_harness/todos/changed` (local host) | `session-store.ts`, `daemon-connection.ts` |
| `stores/automation-store.ts` | automations and runs by host, `pageOpen`, `selectedId` | Fact + UI | — | `applyAutomationSnapshot` ← `daemon-connection.ts`; `useLoadAutomations` | 9 | `_harness/automations/changed` | `session-store.ts`, `daemon-connection.ts` |
| `stores/host-settings-store.ts` | `HostSettings` per host | Fact | — | `applyHostSettings` ← `daemon-connection.ts`; `updateHostSettings` 4 files | 6 | `_harness/settings/changed` | `session-store.ts`, `daemon-connection.ts` |
| `stores/devices-store.ts` | `RemoteDevicesSnapshot` | Fact | — | `setDevicesSnapshot` ← `daemon-connection.ts`; 4 actions in `DevicesPane.tsx` | 2 | `_harness/devices/changed` (local host) | `session-store.ts`, `daemon-connection.ts` |
| `stores/hosting-store.ts` | review and checks per workspace, card summaries | Fact (Cache) | — | `loadReview`, `loadChecks`, polling hooks (3 `setInterval`) | 5 | none (polled) | `session-store.ts`, `daemon-connection.ts` |
| `stores/usage-limits-store.ts` | usage limits per host | Fact (Cache) | `zomfy.usage-limits.v1` | `refreshUsageLimits`, polling | 3 | none (polled) | `daemon-connection.ts` |
| `stores/claude-cli-store.ts` | CLI status per host, updating set | Fact | — | load, update | 3 | none | `session-store.ts`, `daemon-connection.ts` |
| `stores/composer-connectors-store.ts` | MCP servers per chat | Fact (Cache) | — | `noteChatConnectors` ← `ConnectorsSection.tsx`; loader | 3 | none | `daemon-connection.ts` |
| `stores/chat-memo-store.ts` | memo per chat (+ write timers) | Fact (daemon-saved) | — | `editChatMemo`, `flushChatMemo`, `loadChatMemo` | 2 | none | `daemon-connection.ts` |
| `stores/favicon-store.ts` | favicon per connector URL | Cache | — | loader | 1 | none | `session-store.ts`, `daemon-connection.ts` |
| `stores/tasks-store.ts` | Tasks page state, open request for the new-workspace composer | UI | `zomfy.tasks.v1` | `setTasks` 7 files, `openNewWorkspace` 3 | 10 | — | — |
| `stores/terminal-pane-store.ts` | terminal split tree per tab | UI | `zomfy.terminal-panes.v1` | 9 writers, from `terminal-pane-commands.ts`, `pane-split-commands.ts`, `workspace-tab-model.ts` | 5 | — | — |
| `stores/pane-sidebar-store.ts` | per pane: open, panel, width | UI | `zomfy.pane-sidebars.v1` | `show`/`hide`/`togglePaneSidebar` ← `session-store.ts`, `PaneSidebar.tsx`; `syncPaneSidebars` ← `WorkspaceTabs.tsx` | 4 | — | — |
| `stores/panel-tab-store.ts` | panel tabs (drawer panels) | UI | `zomfy.panel-tabs.v1` | `workspace-tab-model.ts` | 2 | — | — |
| `stores/browser-tab-store.ts` | browser tabs, URL history | UI | `zomfy.browser-tabs.v1` | `workspace-tab-model.ts`, `BrowserTabView.tsx` | 4 | — | — |
| `stores/drawer-dock-store.ts` | drawer edge and depth | UI | `zomfy.drawer-dock.v1` (+ legacy `zomfy.drawer-height.v1`) | `ToolDrawer.tsx` | 3 | — | — |
| `stores/drawer-request-store.ts` | one pending "show/hide/toggle drawer" request | UI (a command kept as state) | — | `requestDrawer` 5 files; consumed by `takeDrawerRequest` in `ToolDrawer.tsx` | 6 | — | — |
| `stores/import-store.ts` | one pending import-dialog request | UI (command as state) | — | `openImport` 3, `closeImport` 3 | 6 | — | — |
| `stores/new-thread-store.ts` | agent and options for new threads | UI | `zomfy.new-thread.v1` | 2 files | 3 | — | `settings-store.ts` |
| `stores/review-notes-store.ts` | review notes per diff | UI | `zomfy.review-notes.v1` | `DiffReviewNotes.tsx`, `ReviewNotesShelf.tsx` | 3 | — | — |
| `stores/sidebar-width-store.ts` | sidebar widths | UI | `zomfy.sidebar-widths.v1` | `SidebarResizeHandle.tsx` | 3 | — | — |
| `stores/list-selection.ts`, `stores/prompt-queue.ts` | a selection-store factory; a pure queue rule | — | — | — | 8 / 1 | — | — |

# State outside stores/

| Module | State | Kind | Daemon events / source |
|---|---|---|---|
| `daemon-connection.ts` | 11 bindings: `connections`, `connecting`, `pendingPermissions`, `resolvedAsks`, `loading`, `replayBuffers`, `terminalOutputListeners`, `reconnectAttempts`, `reconnectTimers`, `userDisconnected`, `staleTranscripts` | transport | see [desktop-daemon-connection.md](desktop-daemon-connection.md) |
| `chat-actions.ts` | `stopping` (Map + listeners, `useStopping`), `pendingComposerFocus` (Set + listeners) | UI | `onSessionTransition` |
| `lib/chat-agents.ts` | agents per host (`byHost`, `inFlight`) | Fact | `_harness/chatAgents/changed`; `chatAgentsList` |
| `lib/run-interruptions.ts` | dismissed run toasts | Persisted `zomfy.dismissed-run-toasts.v1` | `_harness/workflowRuns/changed` |
| `lib/lsp/problems-store.ts`, `lsp-documents.ts`, `lsp-providers.ts`, `lsp-client.ts` | diagnostics, open documents, providers (17 bindings) | Fact | `_harness/lsp/event` |
| `plugins/plugin-registry.ts` | plugin snapshot | Fact | requested (`pluginsList`); the daemon's `_harness/plugins/changed` broadcast (`packages/daemon/src/handlers/plugin-handlers.ts:12`) has **no handler** in the desktop |
| `lib/ssh-connections.ts`, `lib/detected-agents.ts`, `lib/quick-commands.ts`, `lib/chat-list.ts`, `lib/host-lists.ts`, `lib/app-update.tsx`, `lib/close-guard.tsx`, `lib/project-dialogs.ts` | SSH lists and dialog; detected CLIs; quick commands; chat list memo; host list memo; update state; close guard; dialog requests | Fact / UI | requested |
| `components/tab-layout/{PaneContext, new-tab-items, NewTabMenu, NewTabDialogs}.tsx`, `components/workflows/{WorkflowStartConfirm, workflow-loop-view}.tsx`, `components/editor/EditorStatus.tsx`, `components/native-chat/ChatLightbox.tsx`, `components/FileIcon.tsx`, `components/layout-preview/ProjectGridPreview.tsx` | `createExternalStore` instances living in component files | UI (two persisted: `zomfy.new-tab-recent.v1`, `zomfy.workflow-loop-view.v1`) | — |

# Daemon notifications → state

The protocol notifications the desktop handles, all registered in one chain in
`daemon-connection.ts` (`openConnection`, lines 243–376). The daemon-side catalogue of who emits
each event is the other half of this table (`docs/refactor/as-is/event-catalogue.md`, written with
the daemon maps).

| Notification | Handler → state | Host filter |
|---|---|---|
| `session/update` | `applyChatUpdate` (`chat-transcript.ts`) → `sessions[].items` via `appendText`/`upsertTool`/`updateSession`; `usage_update` → `chat-store` `usage`; buffered in `replayBuffers` during a replay | all |
| `_harness/state/changed` | `setHarnessState` → `hosts[id].harness`; prunes `sessions`, `editorTabs`, `paneTree`, `activeWorkspaceId`; writes host snapshot | all |
| `_harness/sessions/changed` | `mergeSessions` → `sessions`, `unread`, `activeWorkspaceId`, `activeSessionByWorkspace`; fires transitions → `chat-actions` queue, `agent-notifications.ts`, `lib/tray-sync.ts`, expiring approvals; carries tabs via `tab-layout-store.carryOverOpenChats` | all |
| `_harness/terminals/changed` | `setTerminals` → `terminals`; marks drawer terminals in `tab-layout-store.meta` | all |
| `_harness/terminals/output` | `terminalOutputListeners` (not state) → `components/terminal/terminal-instances.ts` | all |
| `_harness/settings/changed` | `applyHostSettings` → `host-settings-store` | all |
| `_harness/automations/changed` | `applyAutomationSnapshot` → `automation-store` | all |
| `_harness/chatAgents/changed` | `setChatAgents` → `lib/chat-agents.ts` | all |
| `_harness/workflowRuns/changed` | `noteRunChange` (`lib/run-interruptions.ts`) → `workflow-runs-store` | all |
| `_harness/workflowExperiments/changed` | `upsertWorkflowExperiment` → `workflow-experiments-store` | all |
| `_harness/lsp/event` | `dispatchLspEvent` → `lib/lsp/*` | all |
| `_harness/permissions/resolved` | `closeResolvedAsk` → `pendingPermissions`, `resolvedAsks` → `sessions[].items` (permission `chosen`) | all |
| `_harness/projectCatalog/changed` | `setProjectCatalog` → `project-catalog-store` | local only |
| `_harness/todos/changed` | `setTodos` → `inbox-store` | local only |
| `_harness/devices/changed` | `setDevicesSnapshot` → `devices-store` | local only |
| `_harness/bots/changed`, `connectorStatusChanged`, `accessRequestsChanged`, `noticesChanged` | `applyBotsNotification` → `bots-store` | local only |
| `_harness/sessions/autoResumed` | `notifyAutoResumed` (OS notification, not state) | main window only |
| `_harness/plugins/changed` | **not handled** | — |
| request `session/request_permission` | `requestPermission` → `sessions[].items` (permission card), `status = 'needs-you'`, `pendingPermissions` | not in the dashboard window |
| request `_harness/manager/call` | `runManagerTool` (`manager/manager-tool-runner.ts`) | all |

# Marked problems

## State with more than one writer

| State | Writers |
|---|---|
| `sessions[].status` (a daemon fact) | `mergeSessions`, `beginSend`, `endSend` (`session-store.ts`); `sendPrompt` ×2, `requestPermission` (`daemon-connection.ts`); `resumeTurn` ×2 (`chat-actions.ts`) |
| `sessions[].items` | `chat-transcript.ts` (stream), `daemon-connection.ts` (replay, permission cards, send errors), `chat-actions.ts` (notices from 9 functions), `mergeSessions` ("Worked for Ns") |
| `sessions[]` as a whole | `updateSession`: 33 call sites in 6 files |
| `terminals[]` | 9 call sites of `setTerminals` in 4 files; 7 of them are not the broadcast or initial sync |
| `hosts[].harness` | `setHarnessState` from `daemon-connection.ts`, `RelaySetupDialog.tsx`, `lib/project-add-completion.ts` |
| workflow runs | `upsertWorkflowRun` from 5 files plus the notification |
| `activeWorkspaceId` | 12 functions in `session-store.ts`, reached from 18+ files via `selectWorkspace` alone |
| settings | `setSetting` from 24 files |
| `tab-layout-store` | written from 9+ files, including `session-store.ts` |
| "which page fills the main area" | 8 setters in 6 stores (below) |

## The same fact in two places

| Fact | Places | Evidence |
|---|---|---|
| Which tab is in front | `session-store.activeSessionByWorkspace[scope]` and `tab-layout-store.layouts[scope].groups[g].activeTabId` + `focusedGroupId` | `components/tab-layout/workspace-tab-model.ts:245–250` writes both (`selectTab`, then `activateInGroup`) |
| Whether the right sidebar is open, and on which panel | `session-store.rightSidebar` (`zomfy.layout.v1`) and `pane-sidebar-store` (`zomfy.pane-sidebars.v1`) | `setRightSidebar` (line 1078) writes both; the first has 0 readers |
| How an area is split | three tree models: `session-store.paneTree` (`lib/pane-tree.ts`, workspace panes), `tab-layout-store` `LayoutNode` (tab groups), `terminal-pane-store` `PaneNode` (terminal splits) | each with its own split/resize/remove functions and its own storage key |
| Which page fills the main area | `session-store.dashboardOpen`, `sidebar-store.boardOpen`, `tasks-store.open`, `automation-store.pageOpen`, `bots-store.pageOpen`, `app-overlay-store.skills`, `app-overlay-store.projects`, `workflows-store` target | `lib/app-pages.ts` keeps them exclusive with an effect, `useOnePageAtATime`, after a render |
| Whether the person has seen a chat | `session-store.unread` (client) and `Session.seenAt` / `yourTurnSince` (daemon, `chat-seen.ts`) | two rules for "seen" |
| A project's identity and name | `HarnessState.projects` per host, `HarnessState.projectGroups`, `CatalogProject` (`project-catalog-store`) | `allProjects` 32 files; `useProjectCatalog` 9; `catalogEntryOf` / `mainLocationOf` 4 each |
| Daemon facts kept on disk | `zomfy.host-snapshots.v1`, `zomfy.session-snapshots.v1`, `zomfy.usage-limits.v1` | a third copy, for first paint |
| A chat's terminal output | xterm buffers (`terminal-instances.ts`) and the daemon's terminal | outside React state; noted for completeness |

## Stores importing other stores

Runtime edges (16): `session-store.ts` → `tab-layout-store`, `workflows-store`, `sidebar-store`,
`pane-sidebar-store`, `settings-store`; `automation-store`, `bots-store`, `claude-cli-store`,
`devices-store`, `favicon-store`, `host-settings-store`, `hosting-store`, `inbox-store`,
`project-catalog-store` → `session-store.ts`; `new-thread-store` → `settings-store`;
`sidebar-store` → `list-selection`.

Type-only edges (11): `chat-store`, `composer-connectors-store`, `import-store`, `sidebar-store`,
`tasks-store`, `usage-limits-store`, `workflow-agents-store`, `workflow-experiments-store`,
`workflow-runs-store`, `workflows-store` → `session-store.ts` (for `HostId`, `ChatImage`, …);
`prompt-queue` → `chat-store`.

Stores importing the transport: 15 of 34 stores import `daemon-connection.ts`; it imports 8 stores
(`settings`, `host-settings`, `inbox`, `project-catalog`, `workflow-experiments`, `automation`,
`devices`, `bots`) to deliver notifications, and `workflow-runs-store` through `lib/run-interruptions.ts`
(cycle 2 in [desktop-measurements.md](desktop-measurements.md#cycles)).
`project-catalog-store` and `bots-store` also subscribe to every `session-store` change
(`subscribeStore`).

```mermaid
flowchart LR
  DC[daemon-connection.ts]
  SS[session-store.ts]
  TL[tab-layout-store]
  WF[workflows-store]
  SB[sidebar-store]
  PS[pane-sidebar-store]
  ST[settings-store]
  F["9 fact stores: automation, bots, claude-cli, devices, favicon,<br/>host-settings, hosting, inbox, project-catalog"]
  NT[new-thread-store]
  DC --> SS
  DC --> ST
  DC -->|delivers notifications| F
  F -->|harnessRequest| DC
  F -->|useStore / getState / subscribeStore| SS
  SS --> TL
  SS --> WF
  SS --> SB
  SS --> PS
  SS --> ST
  TL -. resolvers injected at load .-> SS
  NT --> ST
```

## Derived state that is stored

| Stored | Derived from | Where |
|---|---|---|
| `columns` | `paneLeaves(paneTree)` | `withPanes`, `session-store.ts:590` |
| `sessions[].title` | `shownTitle(title)`: `t('New thread')` for an unnamed chat; mentions spelled out | `mergeSessions`, `addSession`; a language change shows the old text until the next merge |
| "Worked for Ns" notices in `items` | `turnStartedAt` before and after a merge | `mergeSessions`, line 707 |
| `unread` | status transitions | `mergeSessions`, line 713 |
| `lastActiveWorkspaceId` | the history of `activeWorkspaceId` | module binding read by `sidebarWorkspaceId`; changes to it notify no subscriber |
| `hosts[].label` | `hostLabel(id)` or `harness.host.label` | `setHarnessState`, `upsertHost` |
| one open page | the eight page flags | `useOnePageAtATime` effect in `lib/app-pages.ts` |
| `status: 'working'` before the daemon says so | `SendsInFlight` overlay | `beginSend`, `mergeSessions` |

# Persistence

31 `localStorage` keys or key families (29 `zomfy.*`, 2 `zomfy:*`), read and written by 30 files; each
store reads its key at import and writes on change, with no shared persistence layer or version
policy (suffix `.v1` on 22 keys, none on 9).

| Key | Owner |
|---|---|
| `zomfy.layout.v1` | `session-store.ts` (main window only) |
| `zomfy.host-snapshots.v1`, `zomfy.session-snapshots.v1` | `lib/host-snapshots.ts` (for `session-store.ts`) |
| `zomfy.settings.v1` | `stores/settings-store.ts` |
| `zomfy.tab-layout.v1`, `zomfy.terminal-panes.v1`, `zomfy.pane-sidebars.v1`, `zomfy.panel-tabs.v1`, `zomfy.browser-tabs.v1`, `zomfy.drawer-dock.v1`, `zomfy.drawer-height.v1` (legacy) | layout stores |
| `zomfy.sidebar.v1`, `zomfy.sidebar-widths.v1` | sidebar stores |
| `zomfy.new-thread.v1`, `zomfy.review-notes.v1`, `zomfy.tasks.v1`, `zomfy.usage-limits.v1`, `zomfy.catalogRemoteMatched` | other stores |
| `zomfy.editor-preferences`, `zomfy.lsp-install-hints`, `zomfy.untitled.*` | editor |
| `zomfy.floating-workspace.panel-bounds.v1`, `zomfy.floating-workspace.trigger-position.v1` | floating panel |
| `zomfy.new-tab-recent.v1`, `zomfy.quick-command-recent`, `zomfy.workflow-loop-view.v1`, `zomfy.dismissed-run-toasts.v1`, `zomfy.trayMinimizeNoticeShown`, `zomfy.legacy-home-paths-rewritten` | single components |
| `zomfy:source-control-base-ref:<workspaceId>`, `zomfy:source-control-view-mode` | `components/right-sidebar/source-control/use-branch-context.ts`, `SourceControl.tsx` |

# Not measured

- Render frequency per subscription (only subscription patterns were counted).
- Whether each optimistic write is reverted on every failure path.
- State in Tauri (`src-tauri`) and in the xterm and Monaco instances.

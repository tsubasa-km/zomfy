---
type: Research
title: "Desktop as-is: daemon-connection and chat-actions"
description: "How daemon-connection.ts and chat-actions.ts sit between the protocol and the stores: what each does, how many responsibilities each carries, and who calls them."
status: draft
tags: [architecture, refactoring, desktop, protocol]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T04:40:00Z" }
---

# daemon-connection.ts and chat-actions.ts (as-is)

Measured at `21a5399`. The state these modules write is described field by field in
[desktop-state.md](desktop-state.md); graph numbers are in
[desktop-measurements.md](desktop-measurements.md).

| Module | Lines | Commits 60d | Fan-in | Fan-out | Exports | Module-level state |
|---|---|---|---|---|---|---|
| `apps/desktop/src/daemon-connection.ts` | 830 | 52 | 137 (0 type-only) | 20 | 19 | 11 bindings |
| `apps/desktop/src/chat-actions.ts` | 394 | 21 | 20 | 8 | 27 | 4 bindings |

# Where they sit

```mermaid
flowchart TB
  subgraph views[Views: 63 component files call harnessRequest directly]
    V1[native-chat, ThreadView]
    V2[sidebar, settings, editor, workflows, ...]
  end
  CA[chat-actions.ts<br/>27 exports · 20 importers]
  CT[chat-transcript.ts<br/>applyChatUpdate]
  DC[daemon-connection.ts<br/>19 exports · 137 importers]
  SS[session-store.ts]
  CS[stores/chat-store.ts]
  FS["8 fact stores + lib/chat-agents, lib/lsp,<br/>run-interruptions, manager"]
  ST2[15 stores with their own loaders]
  D[(Daemons: local, WSL, SSH)]

  V1 --> CA
  V1 --> DC
  V2 --> DC
  CA -->|sendPrompt, cancelTurn, harnessRequest, ...| DC
  CA -->|addSession, updateSession, selectSession| SS
  CA -->|queue, draft, catalogs| CS
  DC <-->|ACP over WebSocket| D
  DC -->|session/update| CT
  CT --> SS
  CT -->|usage| CS
  DC -->|hosts, sessions, terminals, batching| SS
  DC -->|22 notification handlers| FS
  ST2 -->|harnessRequest| DC
```

There is no layer between the transport and the features: views, stores and helpers all call
`harnessRequest` (109 of the 137 importers use it, 63 of them `.tsx` components), and the transport
in turn knows every store it feeds.

# daemon-connection.ts

## Responsibilities

| # | Responsibility | Lines | Functions | State |
|---|---|---|---|---|
| 1 | Find or start a host's daemon through Tauri (local, WSL, SSH) or the preview build | 156–192 | `daemonInfo`, `hostFailure`, `describeError`, `isSshHost` | — |
| 2 | Connection lifecycle per host: connect once, reconnect with backoff, user disconnect, close handling | 141–227, 377–442 | `connectHost`, `connectAllHosts`, `disconnectHost`, `openConnection`, `scheduleReconnect`, `requireConnection` | `connections`, `connecting`, `reconnectAttempts`, `reconnectTimers`, `userDisconnected` |
| 3 | Initial sync after connect: state, sessions, terminals, shells in one batch; todos, project catalog, bots, interrupted runs | 393–432 | in `openConnection` | — |
| 4 | Notification routing: 22 handlers into 12 modules | 255–375 | one `.onNotification` chain | — |
| 5 | Request routing: which host owns a request, waiting for unlisted workspaces | 453–493 | `hostOf`, `hostOfUnlisted`, `harnessRequest`, `hostForPath` | — |
| 6 | Transcript replay: `session/load`, buffering live updates, splicing, resync after reconnect | 542–627 | `ensureSessionLoaded`, `reloadSessionTranscript`, `loadTranscript`, `replayFromResponse`, `applyReplay`, `resyncTranscripts` | `loading`, `replayBuffers`, `staleTranscripts` |
| 7 | Approvals: answer the daemon's `session/request_permission`, close asks answered elsewhere, expire on turn end or link loss | 107–130, 766–830 | `requestPermission`, `answerPermission`, `closeResolvedAsk`, `expirePermissions` | `pendingPermissions`, `resolvedAsks` |
| 8 | Prompt sending with optimistic status and give-back on failure | 706–764 | `sendPrompt`, `cancelTurn` | (uses `beginSend`/`endSend` in the store) |
| 9 | Session and terminal commands that also patch the store | 508–540, 629–691 | `addProject`, `createSession`, `createTerminal`, `continueChatInTerminal`, `openClaudeSignIn`, `closeTerminal`, `closeSession` | — |
| 10 | Terminal output fan-out (not stored) | 340–348, 667–673 | `subscribeTerminalOutput` | `terminalOutputListeners` |
| 11 | Manager calls: a manager agent's `_harness/manager/call` runs in this window | 250–254 | → `runManagerTool` | — |
| 12 | Dev hooks and HMR cleanup | 693–704 | `window.__harness` | — |

Twelve responsibilities in one file. 1–2 and 5 are transport; 3, 4 and 10 route events; 6–9 are
chat and terminal behaviour that writes `session-store.ts` directly.

## Who calls it

| Export | Importing files | Main callers |
|---|---|---|
| `harnessRequest` | 109 | 63 components, 15 stores, `chat-actions.ts`, `chat-rename-archive.ts`, `chat-seen.ts`, `lib/*` |
| `createSession` | 10 | `QuickStart.tsx`, `SendToAgentMenu.tsx`, `NewWorkspaceDialog.tsx`, `RelaySetupDialog.tsx`, … |
| `ensureSessionLoaded` | 7 | `chat-actions.ts`, `TabGroupPane.tsx`, `SideChatPanel.tsx`, `ProjectGridPreview.tsx`, `lib/chat-attachments.ts` |
| `connectHost` | 6 | `HostsPane.tsx`, `SidebarHeader.tsx`, `AddRepoHostRow.tsx`, `SshHostPicker.tsx`, `onboarding-steps.tsx` |
| `createTerminal`, `closeTerminal`, `sendPrompt` | 5 each | terminal commands; `chat-actions.ts`, `SendToAgentMenu.tsx`, `NewWorkspaceDialog.tsx`, `RelaySetupDialog.tsx`, `manager-tool-runner.ts` |
| `answerPermission` | 4 | `NativeChatApprovalCard.tsx`, `NativeChatQuestionCard.tsx`, `InboxPanel.tsx`, `manager-tool-runner.ts` |
| `connectAllHosts`, `hostForPath`, `isSshHost` | 3 each | `App.tsx`, `WorkspaceWindow.tsx`, `DashboardWindow.tsx`; add-project dialogs |
| `disconnectHost`, `closeSession`, `cancelTurn` | 2 each | `HostsPane.tsx`, `HostsMenu.tsx`; `SessionRow.tsx`, `side-chat-actions.ts`; `chat-actions.ts`, `WorkspaceMenu.tsx` |
| `addProject`, `reloadSessionTranscript`, `continueChatInTerminal`, `openClaudeSignIn`, `subscribeTerminalOutput` | 1 each | — |

`sendPrompt` is called from 5 files, so `chat-actions.submitPrompt` is not the only way a prompt is
sent: `SendToAgentMenu.tsx`, `NewWorkspaceDialog.tsx`, `RelaySetupDialog.tsx` and
`manager-tool-runner.ts` bypass its queue.

## What it imports

20 modules: `session-store.ts` (20 named functions), `chat-transcript.ts`, 8 stores
(`host-settings`, `settings`, `inbox`, `project-catalog`, `workflow-experiments`, `automation`,
`devices`, `bots`), `lib/run-interruptions.ts`, `lib/chat-agents.ts`, `lib/lsp/lsp-events.ts`,
`manager/manager-tool-runner.ts`, `agent-notifications.ts`, `lib/host-lists.ts`,
`lib/replay-splice.ts`, `lib/expired-approval.ts`, `lib/window-role.ts`, `i18n/i18n.ts`. Each new
daemon-side feature with a notification has added an import here and a handler to the chain (13
notification constants groups from `@zomfy/protocol`), which is why the file changed with
`packages/daemon/src/harness-agent.ts` in 16 commits and with `session-store.ts` in 21.

# chat-actions.ts

## Responsibilities

| # | Responsibility | Exports | Writes |
|---|---|---|---|
| 1 | Send or queue a prompt; give unsent text back to the composer | `submitPrompt`, `isWorking` | `chat-store` (`queue`, `draft`), `tab-layout-store.keepTab` |
| 2 | Follow-up queue: steer, remove, clear, resume, auto-send on turn end, pause on failure | `steerQueued`, `removeQueued`, `clearQueue`, `resumeQueue` (+ `onSessionTransition` listener) | `chat-store` |
| 3 | Stop: cancel, pause the queue, show "stopping" for up to 12 s | `stopTurn`, `useStopping` | module `stopping` map |
| 4 | Composer helpers: append to draft, focus a composer that may not be mounted yet | `appendToDraft`, `requestComposerFocus`, `onComposerFocusRequest` | `chat-store`, module `pendingComposerFocus` |
| 5 | Optimistic option changes with revert | `setSessionOptions`, `setAgentOption`, `setSessionAgent` | `session-store` (`options`, `agentState`, `items`), `chat-store.usage` |
| 6 | Workspace catalogs for the `/` and `@` menus | `loadCatalog`, `loadMentionFiles` | `chat-store` (`catalogs`, `mentionFiles`) |
| 7 | Thread operations: fork, import, show, rewind, reload, continue in terminal, Claude sign-in, resume a turn, auto-resume | `forkChat`, `importThread`, `showThread`, `rewindTo`, `reloadTranscript`, `continueInTerminal`, `signInToClaude`, `resumeTurn`, `setAutoResume`, `forkUnavailableReason`, `continueInTerminalUnavailableReason` | `session-store` (`addSession`, `selectSession`, `updateSession` for notices and optimistic status) |

Seven responsibilities; all are chat behaviour, but they write two stores (`session-store.ts` 11
`updateSession` call sites, `chat-store.ts` 13 `patchChatSession` call sites). Error notices go into the transcript in 9
functions: 4 through the `noteFailure` helper (line 366) and 5 that build the same
`{ kind: 'notice', severity: 'error' }` item inline.

## Who calls it

20 importing files, 17 of them in the chat area. `components/native-chat/NativeChatComposer.tsx`
imports 11 of its 27 exports and `components/ThreadView.tsx` 9. `reloadTranscript` has no importer
(only `window.__chat` in dev). Outside chat: `components/QuickStart.tsx`, `SendToAgentMenu.tsx`,
`bots/BotChatHeader.tsx`, `bots/BotsPage.tsx`, `import/AgentThreadsPanel.tsx`,
`right-sidebar/SideChatPanel.tsx`, `right-sidebar/session-panel/UsageLimitsSection.tsx`,
`lib/chat-attachments.ts`, `side-chat-actions.ts`.

# Observations

| # | Observation | Evidence |
|---|---|---|
| D1 | The transport owns chat, terminal and approval behaviour | responsibilities 6–9 above; 7 `updateSession` call sites and 6 `setTerminals` call sites in `daemon-connection.ts` |
| D2 | The transport imports the stores it feeds, and they import it back | cycle 2 (13 modules) in [desktop-measurements.md](desktop-measurements.md#cycles) |
| D3 | No feature API in front of the daemon | 109 files import `harnessRequest`; 63 are components |
| D4 | Host routing is guessed from request params | `hostOf` reads `workspaceId`, `sessionId`, `terminalId`, `projectId` from untyped params (line 454) |
| D5 | Some notifications are applied for the local host only, inside the handler | 7 handlers check `hostId === LOCAL_HOST` (catalog, todos, devices, 4 bot notifications) |
| D6 | A daemon notification has no handler | `_harness/plugins/changed` is broadcast by `packages/daemon/src/handlers/plugin-handlers.ts:12`; the desktop only requests `pluginsList` |
| D7 | Prompts are sent on two paths | `chat-actions.submitPrompt` (queue-aware) and 4 other callers of `sendPrompt` |
| D8 | Status transitions are a hidden bus | `onSessionTransition` listeners in `daemon-connection.ts`, `chat-actions.ts`, `agent-notifications.ts`, `lib/tray-sync.ts` run after the store updates |

---
type: Research
title: "Event catalogue of the daemon-desktop protocol (as-is)"
description: "Event Storming as a document for the daemon<->desktop link: every protocol method and notification, who sends it, which daemon handler or emitter produces it, which desktop modules consume it and which store state it changes, with duplicates, state with several writers and visible ordering assumptions."
status: draft
tags: [architecture, refactoring, protocol, events, daemon, desktop, as-is]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
sources:
  - { id: catalogue, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/protocol-catalogue.ts", title: "Protocol catalogue script (the appendix table)" }
  - { id: daemon-connection, resource: "https://github.com/tsubasa-km/zomfy/blob/development/apps/desktop/src/daemon-connection.ts", title: "Desktop notification and request handlers" }
  - { id: harness-agent, resource: "https://github.com/tsubasa-km/zomfy/blob/development/packages/daemon/src/harness-agent.ts", title: "Daemon broadcasts and ACP handlers" }
---

# Event catalogue: daemon ↔ desktop (as-is)

Commit `0424327`. The link is one ACP JSON-RPC connection per host over a WebSocket
(`apps/desktop/src/daemon-connection.ts` ↔ `packages/daemon/src/websocket-server.ts`). It carries:

| Kind | Count | Where defined |
|---|---|---|
| ACP methods the desktop calls | 4 (`initialize`, `session/load`, `session/prompt`, `session/cancel`); the daemon also serves `authenticate`, `session/new` | `@agentclientprotocol/sdk`; served in `harness-agent.ts` lines 962–1008 |
| ACP notification daemon → clients | `session/update` (every transcript item) | `emit()` in `harness-agent.ts` line 415 |
| ACP request daemon → client | `session/request_permission` (approvals) | `ask-every-client.ts` |
| `_harness/*` methods client → daemon | 220 | 32 `*_METHODS` constants in `packages/protocol/src` |
| `_harness/*` request daemon → client | 1 (`_harness/manager/call`) | `packages/protocol/src/manager.ts` |
| `_harness/*` notifications daemon → clients | 20 (19 consumed by the desktop) | 14 `*_NOTIFICATIONS` constants |

All notifications are **broadcast to every connected client** (`broadcast()` in `harness-agent.ts`
line 379, and the same pattern in the services). Every `*/changed` notification carries a **full
snapshot** (the whole state, list or record), not a delta.

## The main flow: a prompt turn

```mermaid
sequenceDiagram
  autonumber
  participant P as Person
  participant UI as Desktop UI (composer)
  participant DC as daemon-connection.ts
  participant D as harness-agent.ts prompt()
  participant SR as session-registry.ts
  participant A as Agent adapter (claude-turn / codex-app-server / acp-agent-session)
  participant ST as Desktop stores

  P->>UI: Send
  UI->>DC: chat-actions.ts
  DC->>D: session/prompt
  D->>SR: status working, turnStartedAt
  SR-->>DC: _harness/sessions/changed (full list, to every client)
  DC->>ST: mergeSessions() in session-store.ts (sessions, unread, transitions, active workspace)
  D->>A: run turn
  loop each chunk, tool call, plan, usage
    A->>D: emit(update)
    D->>D: redact secrets, record for replay
    D-->>DC: session/update (to every client)
    DC->>ST: next animation frame: applyChatUpdate() in chat-transcript.ts<br/>writes session-store.ts (updateSession, appendText, upsertTool) and stores/chat-store.ts (patchChatSession)
  end
  opt tool needs approval
    D-->>DC: session/request_permission (asked of every client)
    DC->>UI: approval card
    UI->>DC: answer
    DC->>D: result (first answer wins)
    D-->>DC: _harness/permissions/resolved (others close their card)
  end
  A->>D: stop reason
  D->>SR: status idle / needs-you
  SR-->>DC: _harness/sessions/changed
  D-->>UI: session/prompt result
```

## Notifications: producer → consumer → state

| Notification | Daemon producer (trigger) | Desktop consumer (in `daemon-connection.ts`) | State it changes | Mobile |
|---|---|---|---|---|
| `session/update` (ACP) | `emit()` in `harness-agent.ts`, fed by `claude-turn.ts`, `codex-app-server-events.ts`, `acp-agent-session.ts`, `agent-handoff.ts`, `agent-conversations.ts` and others | `applyChatUpdate()` in `chat-transcript.ts`, once per animation frame; buffered in `replayBuffers` while a `session/load` is open | `session-store.ts` session items (`updateSession`, `appendText`, `upsertTool`) **and** `stores/chat-store.ts` (`patchChatSession`) | `src/lib/host-connection.ts` |
| `_harness/state/changed` | `workspaces.onChange` (`workspace-manager.ts`) → `harness-agent.ts:382` | `setHarnessState()` | `session-store.ts` `hosts[hostId].harness` (projects, workspaces) and the host snapshot cache | yes |
| `_harness/sessions/changed` | `sessions.onChange` (`session-registry.ts`) → `harness-agent.ts:383` | `mergeSessions()` | `session-store.ts` `sessions`, `unread`, `activeWorkspaceId`, `activeSessionByWorkspace`, transitions for notifications | yes |
| `_harness/terminals/changed` | `terminals.onChange` (`terminal-manager.ts`) → `harness-agent.ts:384` | `setTerminals()` | `session-store.ts` terminals of the host | — |
| `_harness/terminals/output` | `terminals.onOutput` → `harness-agent.ts:386` | listeners in `terminalOutputListeners` (not a store) | xterm views | — |
| `_harness/permissions/resolved` | `ask-every-client.ts` | `closeResolvedAsk()` (in `daemon-connection.ts`) | open approval items in `session-store.ts` | yes |
| `_harness/sessions/autoResumed` | `harness-agent.ts` (turn auto-resume) | `notifyAutoResumed()` in `agent-notifications.ts`, main window only | OS notification | — |
| `_harness/settings/changed` | `handlers/settings-handlers.ts` | `applyHostSettings()` | `stores/host-settings-store.ts` | — |
| `_harness/automations/changed` | `automation-service.ts` | `applyAutomationSnapshot()` | `stores/automation-store.ts` | — |
| `_harness/chatAgents/changed` | `handlers/chat-agent-handlers.ts` **and** `handlers/secret-handlers.ts` | `setChatAgents()` in `lib/chat-agents.ts` | module state in `lib/chat-agents.ts` | — |
| `_harness/workflowRuns/changed` | `workflow-engine.ts` | `noteRunChange()` in `lib/run-interruptions.ts` → `upsertWorkflowRun()` | `stores/workflow-runs-store.ts`, plus a toast | — |
| `_harness/workflowExperiments/changed` | `workflow-experiments.ts` | `upsertWorkflowExperiment()` | `stores/workflow-experiments-store.ts` | — |
| `_harness/projectCatalog/changed` | `handlers/project-catalog-handlers.ts` | `setProjectCatalog()`, local host only | `stores/project-catalog-store.ts` | — |
| `_harness/todos/changed` | `handlers/todo-handlers.ts` | `setTodos()`, local host only | `stores/inbox-store.ts` | — |
| `_harness/devices/changed` | `harness-agent.ts` (device store) | `setDevicesSnapshot()`, local host only | `stores/devices-store.ts` | — |
| `_harness/bots/changed` | `bot-service.ts` | `applyBotsNotification()`, local host only | `stores/bots-store.ts` | yes |
| `_harness/bots/connectorStatusChanged` | `bot-service.ts` | `applyBotsNotification()`, local host only | `stores/bots-store.ts` | — |
| `_harness/bots/accessRequestsChanged` | `bot-service.ts` | `applyBotsNotification()`, local host only | `stores/bots-store.ts` | — |
| `_harness/bots/noticesChanged` | `bot-service.ts` | `applyBotsNotification()`, local host only | `stores/bots-store.ts` | — |
| `_harness/lsp/event` | `handlers/lsp-handlers.ts` | `dispatchLspEvent()` in `lib/lsp/lsp-events.ts` | editor diagnostics | — |
| `_harness/plugins/changed` | `handlers/plugin-handlers.ts` | **none** | — | — |

## Requests the daemon sends to a window

| Request | Daemon sender | Desktop handler | Effect |
|---|---|---|---|
| `session/request_permission` | `ask-every-client.ts` (asks every client; the dashboard window refuses) | `requestPermission()` in `daemon-connection.ts` | approval item in `session-store.ts`; expired for a host when its link closes (`expirePermissions`) and asked again by the daemon once a window is back |
| `_harness/manager/call` | `manager-routing.ts` (no `handle(`: it is the one method in the reverse direction) | `runManagerTool()` in `manager/manager-tool-runner.ts` (643 lines) | runs a manager agent's tool against any host this window is connected to; itself calls 13 `_harness/*` methods |

## Methods at a glance

The full table, generated, is in the appendix. Summary:

| Measure | Value |
|---|---|
| Methods | 221 (220 handled by one of 27 `handlers/*-handlers.ts`; `_harness/manager/call` runs the other way) |
| Largest handler files by methods | `workspace-handlers.ts` 29, `file-handlers.ts` 20, `session-handlers.ts` 20, `workflow-handlers.ts` 19, `git-handlers.ts` 18, `terminal-handlers.ts` 16, `bot-handlers.ts` 15, `hosting-handlers.ts` 15 |
| Desktop files that call a method | 110, of which 73 are under `components/` |
| Methods called from a component directly | 114 |
| Methods called only through a store | 42 |
| Methods with 3 or more desktop callers | 17 (e.g. `_harness/workflows/list` 7, `_harness/fs/stat` 5) |
| Desktop files calling the most methods | `stores/bots-store.ts` 15, `daemon-connection.ts` 13, `manager/manager-tool-runner.ts` 13, `chat-actions.ts` 10 |
| Entries no client references | 10: `_harness/chatStatus/mcpToggle`, `_harness/git/diff`, `_harness/hosting/accountRemove`, `_harness/sessions/addContext`, `_harness/floating/cwd/set`, `_harness/projects/reorder`, `_harness/project-groups/create`, `…/update`, `…/remove`, notification `_harness/plugins/changed` (some may be used by agents through the harness MCP tools; not checked) |
| Used by the phone app | 8 of 241 entries |

## Findings

### State with more than one writer

| State | Writers | Evidence |
|---|---|---|
| `hosts[hostId].harness` in `session-store.ts` | the `state/changed` notification, **and** `components/settings/RelaySetupDialog.tsx`, `lib/project-add-completion.ts` from request results | `setHarnessState` is called in 4 files |
| Terminals per host in `session-store.ts` | the `terminals/changed` notification, **and** `lib/hosting-accounts.ts`, `lib/ssh-connections.ts`, `lib/terminal-command-run.ts` | `setTerminals` in 5 files |
| Workflow runs in `stores/workflow-runs-store.ts` | the `workflowRuns/changed` notification, **and** method results in `NativeChatComposer.tsx`, `NewTabDialogs.tsx`, `WorkflowRunMerge.tsx`, `WorkflowsPage.tsx`, `manager-tool-runner.ts`, `lib/run-interruptions.ts` | `upsertWorkflowRun` in 7 files |
| Chat agents in `lib/chat-agents.ts` | the `chatAgents/changed` notification, **and** `components/settings/ChatAgentLaunchSettings.tsx` | `setChatAgents` in 3 files |
| One chat's state, split over two stores | `session-store.ts` (`updateSession`, called from 5 modules) and `stores/chat-store.ts` (`patchChatSession`, called from 6 modules); `chat-transcript.ts` writes both for one `session/update` | — |
| Approval items | `requestPermission()`, `closeResolvedAsk()`, `expirePermissions()`, and the replay in `applyReplay()` which reorders open approvals | all in `daemon-connection.ts` |

The notification and the request result describe the same daemon state, so for these slices the
last message to arrive wins; nothing in the code orders a result against a broadcast of the same
change.

### Duplicate and overlapping messages

- `_harness/chatAgents/changed` is broadcast from two handler files (`chat-agent-handlers.ts`,
  `secret-handlers.ts`).
- One store, four notifications: `stores/bots-store.ts` receives `bots/changed`,
  `bots/connectorStatusChanged`, `bots/accessRequestsChanged`, `bots/noticesChanged`, all through
  `applyBotsNotification()`.
- Every workspace change broadcasts the whole `HarnessState`; every session change the whole session
  list (`session-registry.ts` → `harness-agent.ts:383`); the desktop diffs the list in
  `mergeSessions()` to derive unread marks and transitions.
- Status words overlap across the protocol: `SessionStatus` (`sessions.ts`: idle, working,
  needs-you, error), `ManagedSessionStatus` (`manager.ts`: the same plus unverifiable) and
  `TurnPhase` (`turn-taking.ts`: needs-answer, working, background, your-turn, quiet).
- `_harness/plugins/changed` is sent and nobody listens.

### Ordering assumptions visible in the code

1. **Transcript replay vs live updates.** While `session/load` is open, live `session/update`s for
   that session are buffered (`replayBuffers`, `daemon-connection.ts:133`), then spliced after the
   replay by `spliceReplay(buffered, through)`; the daemon must mark how far its replay goes.
2. **Frame batching only for transcripts.** `session/update` is applied in the next animation frame
   (`batchUntilFrame`), every other notification at once. A `sessions/changed` that marks a turn
   finished can therefore be applied before that turn's last chunks within the same frame.
3. **Snapshot on connect.** After `initialize`, the desktop asks `state/get`, `sessions/list`,
   `terminals/list`, `shells/list` together and applies them in one batch, while notifications from
   the same daemon are already being handled; an older snapshot can land after a newer broadcast.
4. **Approvals.** Asked of every client; the first answer wins and `permissions/resolved` closes the
   others. A window that disconnects expires its asks and relies on the daemon asking again.
5. **Local-host-only notifications.** Seven notifications (`projectCatalog/changed`,
   `todos/changed`, `devices/changed` and the four bots notifications) are applied only when they
   come from the local host; the same message from a WSL or SSH daemon is dropped.
6. **Daemon start-up order.** `registerAutomationHandlers` must run before `registerBotHandlers`,
   which reads `services.automations` at registration (`handlers/bot-handlers.ts:136`).

## Appendix: every method and notification

Generated by `bun scripts/arch/protocol-catalogue.ts` (copied from `.arch-out/protocol-catalogue.md`).
"M" is a method, "N" a notification. Paths are relative to `packages/daemon/src`,
`apps/desktop/src` or `apps/mobile`. A reference is `CONST.key` or the literal wire name; a daemon
file with `handle(` on it is the handler.

### `packages/protocol/src/automations.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/automations/list` | `handlers/automation-handlers.ts` | — | `stores/automation-store.ts` | `stores/automation-store.ts` | — |
| M | `_harness/automations/create` | `handlers/automation-handlers.ts` | — | `components/automations/AutomationEditorDialog.tsx` | — | — |
| M | `_harness/automations/update` | `handlers/automation-handlers.ts` | — | `components/automations/AutomationEditorDialog.tsx`, `components/automations/AutomationsPage.tsx`, `components/settings/BotsPane.tsx` | — | — |
| M | `_harness/automations/delete` | `handlers/automation-handlers.ts` | — | `components/automations/AutomationsPage.tsx` | — | — |
| M | `_harness/automations/runNow` | `handlers/automation-handlers.ts` | — | `components/automations/AutomationsPage.tsx` | — | — |
| N | `_harness/automations/changed` | — | `automation-service.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/bots.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/bots/list` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | `src/lib/host-connection.ts` |
| M | `_harness/bots/create` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/update` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/delete` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/pause` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/connectorStatus` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/connectorPair` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/connectorUnpair` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/askers` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/accessRequests` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/answerAccessRequest` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/chatCreate` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | `src/lib/bots.ts` |
| M | `_harness/bots/notices` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/dismissNotice` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| M | `_harness/bots/action` | `handlers/bot-handlers.ts` | — | `stores/bots-store.ts` | `stores/bots-store.ts` | — |
| N | `_harness/bots/changed` | — | `bot-service.ts` | `daemon-connection.ts`, `lib/bot-state.ts` | — | `src/lib/host-connection.ts` |
| N | `_harness/bots/connectorStatusChanged` | — | `bot-service.ts` | `daemon-connection.ts`, `lib/bot-state.ts` | — | — |
| N | `_harness/bots/accessRequestsChanged` | — | `bot-service.ts` | `daemon-connection.ts`, `lib/bot-state.ts` | — | — |
| N | `_harness/bots/noticesChanged` | — | `bot-service.ts` | `daemon-connection.ts`, `lib/bot-state.ts` | — | — |

### `packages/protocol/src/chat-agents.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/chatAgents/list` | `handlers/chat-agent-handlers.ts` | — | `lib/chat-agents.ts` | — | — |
| M | `_harness/chatAgents/setLaunch` | `handlers/chat-agent-handlers.ts` | — | `components/settings/ChatAgentLaunchSettings.tsx` | — | — |
| N | `_harness/chatAgents/changed` | — | `handlers/chat-agent-handlers.ts`, `handlers/secret-handlers.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/chat-attachments.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/chatAttachments/save` | `handlers/chat-attachment-handlers.ts` | — | `lib/chat-attachments.ts` | — | — |

### `packages/protocol/src/chat-status.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/chatStatus/mcp` | `handlers/chat-status-handlers.ts` | — | `components/right-sidebar/session-panel/ConnectorsSection.tsx`, `stores/composer-connectors-store.ts` | `stores/composer-connectors-store.ts` | — |
| M | `_harness/chatStatus/mcpReconnect` | `handlers/chat-status-handlers.ts` | — | `components/right-sidebar/session-panel/ConnectorsSection.tsx` | — | — |
| M | `_harness/chatStatus/mcpToggle` | `handlers/chat-status-handlers.ts` | — | — | — | — |
| M | `_harness/chatStatus/mcpAuthenticate` | `handlers/chat-status-handlers.ts` | — | `components/right-sidebar/session-panel/ConnectorsSection.tsx` | — | — |
| M | `_harness/chatStatus/mcpCallback` | `handlers/chat-status-handlers.ts` | — | `components/right-sidebar/session-panel/ConnectorsSection.tsx` | — | — |
| M | `_harness/chatStatus/usageLimits` | `handlers/chat-status-handlers.ts` | — | `stores/usage-limits-store.ts` | `stores/usage-limits-store.ts` | — |
| M | `_harness/favicon` | `handlers/chat-status-handlers.ts` | — | `stores/favicon-store.ts` | `stores/favicon-store.ts` | — |

### `packages/protocol/src/files.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/fs/list` | `handlers/file-handlers.ts` | — | `components/editor/EditorBreadcrumbs.tsx`, `components/right-sidebar/FileExplorer.tsx`, `components/tab-layout/workspace-file-index.ts` | — | — |
| M | `_harness/fs/read` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts`, `lib/lsp/lsp-models.ts`, `lib/lsp/lsp-workspace-edit.ts` | — | — |
| M | `_harness/fs/write` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts`, `lib/lsp/lsp-workspace-edit.ts` | — | — |
| M | `_harness/search` | `handlers/file-handlers.ts` | — | `components/right-sidebar/SearchPanel.tsx` | — | — |
| M | `_harness/fs/create` | `handlers/file-handlers.ts` | — | `components/right-sidebar/FileExplorer.tsx`, `lib/lsp/lsp-workspace-edit.ts` | — | — |
| M | `_harness/fs/rename` | `handlers/file-handlers.ts` | — | `components/right-sidebar/FileExplorer.tsx`, `lib/lsp/lsp-workspace-edit.ts` | — | — |
| M | `_harness/fs/delete` | `handlers/file-handlers.ts` | — | `components/right-sidebar/FileExplorer.tsx`, `lib/lsp/lsp-workspace-edit.ts` | — | — |
| M | `_harness/fs/duplicate` | `handlers/file-handlers.ts` | — | `components/right-sidebar/FileExplorer.tsx` | — | — |
| M | `_harness/search/replace` | `handlers/file-handlers.ts` | — | `components/right-sidebar/SearchPanel.tsx` | — | — |
| M | `_harness/fs/readBinary` | `handlers/file-handlers.ts` | — | `components/editor/BinaryFileView.tsx`, `components/editor/MarkdownPreview.tsx`, `components/EditorTabViews.tsx`, `components/native-chat/NativeChatPathCode.tsx` | — | — |
| M | `_harness/fs/readRevision` | `handlers/file-handlers.ts` | — | `components/EditorTabViews.tsx` | — | — |
| M | `_harness/fs/stat` | `handlers/file-handlers.ts` | — | `components/editor/TextFileEditor.tsx`, `components/editor/untitled-save.tsx`, `components/editor/use-file-disk-watch.ts`, `components/EditorTabViews.tsx`, `components/settings/RelaySetupDialog.tsx` | — | — |
| M | `_harness/fs/readText` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts` | — | — |
| M | `_harness/fs/writeBegin` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts` | — | — |
| M | `_harness/fs/writeChunk` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts` | — | — |
| M | `_harness/fs/writeCommit` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts` | — | — |
| M | `_harness/fs/writeAbort` | `handlers/file-handlers.ts` | — | `components/editor/document-transfer.ts` | — | — |
| M | `_harness/fs/lineIndex` | `handlers/file-handlers.ts` | — | `components/editor/LargeFileViewer.tsx` | — | — |
| M | `_harness/fs/readLines` | `handlers/file-handlers.ts` | — | `components/editor/LargeFileViewer.tsx` | — | — |
| M | `_harness/fs/findInFile` | `handlers/file-handlers.ts` | — | `components/editor/LargeFileViewer.tsx` | — | — |

### `packages/protocol/src/git.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/git/repositories` | `handlers/git-handlers.ts` | — | `hooks/use-git-status.ts` | — | — |
| M | `_harness/git/status` | `handlers/git-handlers.ts` | — | `components/workflows/WorkflowStartConfirm.tsx`, `hooks/use-git-status.ts` | — | — |
| M | `_harness/git/diff` | `handlers/git-handlers.ts` | — | — | — | — |
| M | `_harness/git/stage` | `handlers/git-handlers.ts` | — | `components/editor/TextFileEditor.tsx`, `components/right-sidebar/SourceControl.tsx` | — | — |
| M | `_harness/git/unstage` | `handlers/git-handlers.ts` | — | `components/right-sidebar/SourceControl.tsx` | — | — |
| M | `_harness/git/discard` | `handlers/git-handlers.ts` | — | `components/right-sidebar/SourceControl.tsx` | — | — |
| M | `_harness/git/commit` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/push` | `handlers/git-handlers.ts` | — | `components/right-sidebar/checks/CreateReviewComposer.tsx`, `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/pull` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/fetch` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/sync` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/history` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-branch-context.ts` | — | — |
| M | `_harness/git/commitChanges` | `handlers/git-handlers.ts` | — | `components/right-sidebar/SourceControl.tsx` | — | — |
| M | `_harness/git/branchCompare` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-branch-context.ts` | — | — |
| M | `_harness/git/baseRefs` | `handlers/git-handlers.ts` | — | `components/right-sidebar/SourceControl.tsx` | — | — |
| M | `_harness/git/generateCommitMessage` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/cancelCommitMessage` | `handlers/git-handlers.ts` | — | `components/right-sidebar/source-control/use-commit-flows.ts` | — | — |
| M | `_harness/git/localBranches` | `handlers/git-handlers.ts` | — | `components/native-chat/use-zomfy-mentions.ts` | — | — |

### `packages/protocol/src/hosting.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/hosting/review` | `handlers/hosting-handlers.ts` | — | `stores/hosting-store.ts` | `stores/hosting-store.ts` | — |
| M | `_harness/hosting/reviewSummaries` | `handlers/hosting-handlers.ts` | — | `stores/hosting-store.ts` | `stores/hosting-store.ts` | — |
| M | `_harness/hosting/checks` | `handlers/hosting-handlers.ts` | — | `stores/hosting-store.ts` | `stores/hosting-store.ts` | — |
| M | `_harness/hosting/reviewComments` | `handlers/hosting-handlers.ts` | — | `components/right-sidebar/checks/ReviewCommentsSection.tsx` | — | — |
| M | `_harness/hosting/reviewFiles` | `handlers/hosting-handlers.ts` | — | `components/right-sidebar/checks/ReviewCommentsSection.tsx`, `components/right-sidebar/checks/ReviewFilesSection.tsx` | — | — |
| M | `_harness/hosting/createDefaults` | `handlers/hosting-handlers.ts` | — | `components/right-sidebar/checks/CreateReviewComposer.tsx` | — | — |
| M | `_harness/hosting/createReview` | `handlers/hosting-handlers.ts` | — | `components/right-sidebar/checks/CreateReviewComposer.tsx` | — | — |
| M | `_harness/hosting/workItems` | `handlers/hosting-handlers.ts` | — | `components/tasks/use-work-items.ts`, `components/tasks/WorkItemPicker.tsx` | — | — |
| M | `_harness/hosting/workItem` | `handlers/hosting-handlers.ts` | — | `components/sidebar/NewWorkspaceDialog.tsx`, `components/tasks/WorkItemDetail.tsx` | — | — |
| M | `_harness/hosting/checkoutReview` | `handlers/hosting-handlers.ts` | — | `components/sidebar/NewWorkspaceDialog.tsx` | — | — |
| M | `_harness/hosting/accounts` | `handlers/hosting-handlers.ts` | — | `lib/hosting-accounts.ts` | — | — |
| M | `_harness/hosting/accountAddToken` | `handlers/hosting-handlers.ts` | — | `components/sidebar/HostingAccountField.tsx` | — | — |
| M | `_harness/hosting/accountRemove` | `handlers/hosting-handlers.ts` | — | — | — | — |
| M | `_harness/hosting/accountLogin` | `handlers/hosting-handlers.ts` | — | `lib/hosting-accounts.ts` | — | — |
| M | `_harness/hosting/remoteOf` | `handlers/hosting-handlers.ts` | — | `components/sidebar/AddRepoDialog.tsx`, `components/sidebar/ProjectSettingsDialog.tsx`, `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |

### `packages/protocol/src/index.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| N | `_harness/state/changed` | — | `harness-agent.ts` | `daemon-connection.ts` | — | `src/lib/host-connection.ts` |
| N | `_harness/sessions/changed` | — | `harness-agent.ts` | `daemon-connection.ts` | — | `src/lib/host-connection.ts` |
| N | `_harness/terminals/changed` | — | `harness-agent.ts` | `daemon-connection.ts` | — | — |
| N | `_harness/terminals/output` | — | `harness-agent.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/lsp.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/lsp/open` | `handlers/lsp-handlers.ts` | — | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/request` | `handlers/lsp-handlers.ts` | `lsp-manager.ts` | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/notify` | `handlers/lsp-handlers.ts` | `lsp-manager.ts` | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/cancel` | `handlers/lsp-handlers.ts` | `lsp-manager.ts` | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/respond` | `handlers/lsp-handlers.ts` | `lsp-manager.ts` | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/keepAlive` | `handlers/lsp-handlers.ts` | — | `lib/lsp/lsp-client.ts` | — | — |
| M | `_harness/lsp/readExternal` | `handlers/lsp-handlers.ts` | `lsp-manager.ts` | `lib/lsp/lsp-models.ts` | — | — |
| M | `_harness/lsp/servers` | `handlers/lsp-handlers.ts` | — | `components/settings/LanguageServerSettings.tsx` | — | — |
| M | `_harness/lsp/setServer` | `handlers/lsp-handlers.ts` | — | `components/settings/LanguageServerSettings.tsx` | — | — |
| N | `_harness/lsp/event` | — | `handlers/lsp-handlers.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/manager.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/manager/call` | — | `manager-routing.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/permission-asks.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| N | `_harness/permissions/resolved` | — | `ask-every-client.ts` | `daemon-connection.ts` | — | `src/lib/host-connection.ts` |

### `packages/protocol/src/plugins.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/plugins/list` | `handlers/plugin-handlers.ts` | — | `plugins/plugin-registry.ts` | — | — |
| M | `_harness/plugins/set-enabled` | `handlers/plugin-handlers.ts` | — | `plugins/plugin-registry.ts` | — | — |
| M | `_harness/plugins/panel` | `handlers/plugin-handlers.ts` | — | `components/right-sidebar/PluginPanel.tsx` | — | — |
| N | `_harness/plugins/changed` | — | `handlers/plugin-handlers.ts` | — | — | — |

### `packages/protocol/src/ports.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/ports/list` | `handlers/port-handlers.ts` | — | `components/right-sidebar/PortsPanel.tsx` | — | — |
| M | `_harness/ports/kill` | `handlers/port-handlers.ts` | — | `components/right-sidebar/PortsPanel.tsx` | — | — |

### `packages/protocol/src/project-catalog.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/projectCatalog/list` | `handlers/project-catalog-handlers.ts` | — | `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |
| M | `_harness/projectCatalog/sync` | `handlers/project-catalog-handlers.ts` | — | `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |
| M | `_harness/projectCatalog/place` | `handlers/project-catalog-handlers.ts` | — | `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |
| M | `_harness/projectCatalog/detach` | `handlers/project-catalog-handlers.ts` | — | `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |
| M | `_harness/projectCatalog/rename` | `handlers/project-catalog-handlers.ts` | — | `stores/project-catalog-store.ts` | `stores/project-catalog-store.ts` | — |
| N | `_harness/projectCatalog/changed` | — | `handlers/project-catalog-handlers.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/quick-open.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/quick-open/files` | `handlers/quick-open-handlers.ts` | — | `components/QuickOpen.tsx` | — | — |

### `packages/protocol/src/remote-devices.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/devices/list` | `handlers/remote-device-handlers.ts` | — | `stores/devices-store.ts` | `stores/devices-store.ts` | — |
| M | `_harness/devices/offer` | `handlers/remote-device-handlers.ts` | — | `stores/devices-store.ts` | `stores/devices-store.ts` | — |
| M | `_harness/devices/revoke` | `handlers/remote-device-handlers.ts` | — | `stores/devices-store.ts` | `stores/devices-store.ts` | — |
| M | `_harness/devices/setListener` | `handlers/remote-device-handlers.ts` | — | `stores/devices-store.ts` | `stores/devices-store.ts` | — |
| N | `_harness/devices/changed` | — | `harness-agent.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/secrets.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/secrets/list` | `handlers/secret-handlers.ts` | — | `components/settings/SecretsPane.tsx` | — | — |
| M | `_harness/secrets/save` | `handlers/secret-handlers.ts` | — | `components/settings/SecretsPane.tsx` | — | — |
| M | `_harness/secrets/delete` | `handlers/secret-handlers.ts` | — | `components/settings/SecretsPane.tsx` | — | — |
| M | `_harness/environment/reload` | `handlers/secret-handlers.ts` | — | `components/settings/SecretsPane.tsx` | — | — |

### `packages/protocol/src/session-notes.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/sessions/note/read` | `handlers/session-note-handlers.ts` | — | `stores/chat-memo-store.ts` | `stores/chat-memo-store.ts` | — |
| M | `_harness/sessions/note/write` | `handlers/session-note-handlers.ts` | — | `stores/chat-memo-store.ts` | `stores/chat-memo-store.ts` | — |

### `packages/protocol/src/sessions.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/sessions/list` | `handlers/session-handlers.ts` | — | `daemon-connection.ts` | — | `src/lib/host-connection.ts` |
| M | `_harness/sessions/create` | `handlers/session-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/sessions/close` | `handlers/session-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/sessions/setOptions` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/catalog` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/fork` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/rewind` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/history` | `handlers/session-handlers.ts` | `agent-conversations.ts` | `components/import/AgentThreadsPanel.tsx`, `components/import/ImportDialog.tsx`, `components/native-chat/NativeChatEmptyState.tsx` | — | — |
| M | `_harness/sessions/resume` | `handlers/session-handlers.ts` | `agent-conversations.ts` | `chat-actions.ts` | — | — |
| M | `_harness/sessions/mentionFiles` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/setAgentOption` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/move` | `handlers/session-handlers.ts` | — | `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/sessions/addContext` | `handlers/session-handlers.ts` | — | — | — | — |
| M | `_harness/sessions/consultLead` | `handlers/session-handlers.ts` | — | `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/sessions/rename` | `handlers/session-handlers.ts` | — | `chat-rename-archive.ts` | — | — |
| M | `_harness/sessions/setArchived` | `handlers/session-handlers.ts` | — | `chat-rename-archive.ts` | — | — |
| M | `_harness/sessions/setAgent` | `handlers/session-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/continueInTerminal` | `handlers/session-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/sessions/claudeSignIn` | `handlers/session-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/sessions/markSeen` | `handlers/session-handlers.ts` | — | `chat-seen.ts` | — | — |

### `packages/protocol/src/settings.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/settings/get` | `handlers/settings-handlers.ts` | — | `stores/host-settings-store.ts` | `stores/host-settings-store.ts` | — |
| M | `_harness/settings/update` | `handlers/settings-handlers.ts` | — | `stores/host-settings-store.ts` | `stores/host-settings-store.ts` | — |
| M | `_harness/settings/claudeCli` | `handlers/settings-handlers.ts` | — | `stores/claude-cli-store.ts` | `stores/claude-cli-store.ts` | — |
| M | `_harness/settings/claudeCliUpdate` | `handlers/settings-handlers.ts` | — | `stores/claude-cli-store.ts` | `stores/claude-cli-store.ts` | — |
| N | `_harness/settings/changed` | — | `handlers/settings-handlers.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/side-chats.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/sideChats/create` | `handlers/side-chat-handlers.ts` | — | `side-chat-actions.ts` | — | — |

### `packages/protocol/src/skills.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/skills/discover` | `handlers/skill-handlers.ts` | — | `components/skills/SkillsPage.tsx`, `components/workflows/WorkflowToolsEditor.tsx` | — | — |
| M | `_harness/skills/read` | `handlers/skill-handlers.ts` | — | `components/skills/SkillDetailDialog.tsx` | — | — |
| M | `_harness/skills/trash` | `handlers/skill-handlers.ts` | — | `components/skills/SkillsPage.tsx` | — | — |
| M | `_harness/skills/copy` | `handlers/skill-handlers.ts` | — | `components/skills/SkillDetailDialog.tsx` | — | — |
| M | `_harness/skills/bundledList` | `handlers/skill-handlers.ts` | — | `components/sidebar/BundledSkillsSettings.tsx` | — | — |
| M | `_harness/skills/bundledSet` | `handlers/skill-handlers.ts` | — | `components/sidebar/BundledSkillsSettings.tsx` | — | — |
| M | `_harness/skills/bundledReplace` | `handlers/skill-handlers.ts` | — | `components/sidebar/BundledSkillsSettings.tsx` | — | — |

### `packages/protocol/src/ssh-connections.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/sshConnections/list` | `handlers/ssh-connection-handlers.ts` | — | `lib/ssh-connections.ts` | — | — |
| M | `_harness/sshConnections/save` | `handlers/ssh-connection-handlers.ts` | — | `lib/ssh-connections.ts` | — | — |
| M | `_harness/sshConnections/delete` | `handlers/ssh-connection-handlers.ts` | — | `lib/ssh-connections.ts` | — | — |
| M | `_harness/sshConnections/open` | `handlers/ssh-connection-handlers.ts` | — | `lib/ssh-connections.ts` | — | — |

### `packages/protocol/src/terminals.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/terminals/shells` | `handlers/terminal-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/terminals/list` | `handlers/terminal-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/terminals/create` | `handlers/terminal-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/terminals/attach` | `handlers/terminal-handlers.ts` | — | `components/terminal/terminal-instances.ts`, `lib/terminal-screen-text.ts` | — | — |
| M | `_harness/terminals/input` | `handlers/terminal-handlers.ts` | — | `components/TerminalView.tsx`, `lib/quick-commands.ts` | — | — |
| M | `_harness/terminals/resize` | `handlers/terminal-handlers.ts` | — | `components/TerminalView.tsx` | — | — |
| M | `_harness/terminals/close` | `handlers/terminal-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/terminals/restart` | `handlers/terminal-handlers.ts` | — | `components/TerminalView.tsx` | — | — |
| M | `_harness/terminals/rename` | `handlers/terminal-handlers.ts` | — | `components/TerminalView.tsx`, `lib/terminal-command-run.ts` | — | — |
| M | `_harness/terminals/setInline` | `handlers/terminal-handlers.ts` | — | `lib/terminal-command-run.ts` | — | — |
| M | `_harness/terminals/resolvePaths` | `handlers/terminal-handlers.ts` | — | `lib/terminal-file-links.ts` | — | — |
| M | `_harness/terminals/agentControl` | `handlers/terminal-handlers.ts` | — | `components/terminal/TerminalAgentControlBar.tsx` | — | — |
| M | `_harness/terminals/agents` | `handlers/terminal-handlers.ts` | — | `lib/detected-agents.ts` | — | — |
| M | `_harness/quickCommands/list` | `handlers/terminal-handlers.ts` | — | `lib/quick-commands.ts` | — | — |
| M | `_harness/quickCommands/save` | `handlers/terminal-handlers.ts` | — | `lib/quick-commands.ts` | — | — |
| M | `_harness/quickCommands/remove` | `handlers/terminal-handlers.ts` | — | `lib/quick-commands.ts` | — | — |

### `packages/protocol/src/todos.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/todos/list` | `handlers/todo-handlers.ts` | — | `daemon-connection.ts` | — | — |
| M | `_harness/todos/add` | `handlers/todo-handlers.ts` | — | `stores/inbox-store.ts` | `stores/inbox-store.ts` | — |
| M | `_harness/todos/update` | `handlers/todo-handlers.ts` | — | `stores/inbox-store.ts` | `stores/inbox-store.ts` | — |
| M | `_harness/todos/remove` | `handlers/todo-handlers.ts` | — | `stores/inbox-store.ts` | `stores/inbox-store.ts` | — |
| N | `_harness/todos/changed` | — | `handlers/todo-handlers.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/turn-recovery.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/sessions/resumeTurn` | `handlers/turn-recovery-handlers.ts` | — | `chat-actions.ts` | — | — |
| M | `_harness/sessions/setAutoResume` | `handlers/turn-recovery-handlers.ts` | — | `chat-actions.ts` | — | — |
| N | `_harness/sessions/autoResumed` | — | `harness-agent.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/voice.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/voice/transcribe` | `handlers/voice-handlers.ts` | — | `components/native-chat/NativeChatDictationButton.tsx` | — | — |

### `packages/protocol/src/workflow-access.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/workflowAgents/list` | `handlers/workflow-handlers.ts` | — | `manager/manager-tool-runner.ts`, `stores/workflow-agents-store.ts` | `stores/workflow-agents-store.ts` | — |
| M | `_harness/workflowAgents/save` | `handlers/workflow-handlers.ts` | — | `stores/workflow-agents-store.ts` | `stores/workflow-agents-store.ts` | — |
| M | `_harness/workflowAgents/remove` | `handlers/workflow-handlers.ts` | — | `stores/workflow-agents-store.ts` | `stores/workflow-agents-store.ts` | — |

### `packages/protocol/src/workflow-experiments.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/workflowExperiments/start` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowCompareDialog.tsx` | — | — |
| M | `_harness/workflowExperiments/list` | `handlers/workflow-handlers.ts` | — | `stores/workflow-experiments-store.ts` | `stores/workflow-experiments-store.ts` | — |
| M | `_harness/workflowExperiments/stop` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowExperimentView.tsx` | — | — |
| M | `_harness/workflowExperiments/remove` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowExperimentView.tsx` | — | — |
| N | `_harness/workflowExperiments/changed` | — | `workflow-experiments.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/workflow-suggestions.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/workflows/suggest` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowSuggestDialog.tsx` | — | — |

### `packages/protocol/src/workflows.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/workflows/list` | `handlers/workflow-handlers.ts` | — | `components/native-chat/NativeChatWorkflowPicker.tsx`, `components/native-chat/use-mention-workflows.ts`, `components/tab-layout/new-tab-items.tsx`, `components/workflows/WorkflowCopyMenu.tsx`, `components/workflows/WorkflowsPage.tsx`, `components/workflows/WorkflowStartConfirm.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflows/save` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowsPage.tsx`, `components/workflows/WorkflowStartConfirm.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflows/remove` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowsPage.tsx` | — | — |
| M | `_harness/workflowRuns/start` | `handlers/workflow-handlers.ts` | — | `components/native-chat/NativeChatComposer.tsx`, `components/tab-layout/NewTabDialogs.tsx`, `components/workflows/WorkflowsPage.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflowRuns/list` | `handlers/workflow-handlers.ts` | — | `manager/manager-tool-runner.ts`, `stores/workflow-runs-store.ts` | `stores/workflow-runs-store.ts` | — |
| M | `_harness/workflowRuns/answer` | `handlers/workflow-handlers.ts` | — | `components/native-chat/NativeChatWorkflowRunCard.tsx`, `components/workflows/WorkflowRunView.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflowRuns/stop` | `handlers/workflow-handlers.ts` | — | `components/native-chat/NativeChatWorkflowRunCard.tsx`, `components/workflows/WorkflowRunView.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflowRuns/resume` | `handlers/workflow-handlers.ts` | — | `lib/run-interruptions.ts`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workflowRuns/interrupted` | `handlers/workflow-handlers.ts` | — | `lib/run-interruptions.ts` | — | — |
| M | `_harness/workflowRuns/merge` | `handlers/workflow-handlers.ts` | — | `components/workflows/WorkflowRunMerge.tsx` | — | — |
| M | `_harness/workflowRuns/askPerson` | `handlers/workflow-handlers.ts` | — | `manager/manager-tool-runner.ts` | — | — |
| N | `_harness/workflowRuns/changed` | — | `workflow-engine.ts` | `daemon-connection.ts` | — | — |

### `packages/protocol/src/workspaces.ts`

| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |
|---|---|---|---|---|---|---|
| M | `_harness/state/get` | `handlers/workspace-handlers.ts` | — | `components/settings/RelaySetupDialog.tsx`, `daemon-connection.ts`, `lib/project-add-completion.ts` | — | `src/lib/host-connection.ts` |
| M | `_harness/projects/add` | `handlers/workspace-handlers.ts` | — | `components/settings/RelaySetupDialog.tsx`, `components/sidebar/AddRepoDialog.tsx`, `daemon-connection.ts`, `lib/project-add-completion.ts` | — | — |
| M | `_harness/projects/remove` | `handlers/workspace-handlers.ts` | — | `components/projects/ProjectsPage.tsx`, `components/Sidebar.tsx` | — | — |
| M | `_harness/workspaces/create` | `handlers/workspace-handlers.ts` | — | `components/QuickStart.tsx`, `components/sidebar/NewWorkspaceDialog.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/workspaces/remove` | `handlers/workspace-handlers.ts` | — | `components/sidebar/CleanupMergedDialog.tsx`, `components/workspace-dialogs.tsx` | — | — |
| M | `_harness/workspaces/update` | `handlers/workspace-handlers.ts` | — | `components/sidebar/WorkspaceMenu.tsx`, `components/workspace-dialogs.tsx` | — | — |
| M | `_harness/git/branches` | `handlers/workspace-handlers.ts` | — | `components/sidebar/NewWorkspaceDialog.tsx`, `components/sidebar/ProjectSettingsDialog.tsx` | — | — |
| M | `_harness/floating/cwd/set` | `handlers/workspace-handlers.ts` | — | — | — | — |
| M | `_harness/import/orca` | `handlers/workspace-handlers.ts` | — | `components/import/ImportDialog.tsx` | — | — |
| M | `_harness/projects/update` | `handlers/workspace-handlers.ts` | — | `components/sidebar/ProjectSettingsDialog.tsx` | — | — |
| M | `_harness/projects/relocate` | `handlers/workspace-handlers.ts` | — | `components/sidebar/ProjectSettingsDialog.tsx`, `manager/manager-tool-runner.ts` | — | — |
| M | `_harness/projects/reorder` | `handlers/workspace-handlers.ts` | — | — | — | — |
| M | `_harness/projects/hooks` | `handlers/workspace-handlers.ts` | — | `components/right-sidebar/ProjectPanel.tsx`, `components/sidebar/NewWorkspaceDialog.tsx`, `components/sidebar/ProjectSettingsDialog.tsx` | — | — |
| M | `_harness/projects/clone` | `handlers/workspace-handlers.ts` | — | `components/settings/RelaySetupDialog.tsx`, `components/sidebar/AddRepoDialog.tsx` | — | — |
| M | `_harness/projects/create-repo` | `handlers/workspace-handlers.ts` | — | `components/sidebar/AddRepoDialog.tsx` | — | — |
| M | `_harness/projects/creation-defaults` | `handlers/workspace-handlers.ts` | — | `components/settings/RelaySetupDialog.tsx`, `components/sidebar/AddRepoDialog.tsx` | — | — |
| M | `_harness/project-groups/create` | `handlers/workspace-handlers.ts` | — | — | — | — |
| M | `_harness/project-groups/update` | `handlers/workspace-handlers.ts` | — | — | — | — |
| M | `_harness/project-groups/remove` | `handlers/workspace-handlers.ts` | — | — | — | — |
| M | `_harness/workspaces/reorder` | `handlers/workspace-handlers.ts` | — | `components/sidebar/WorkspaceBoard.tsx` | — | — |
| M | `_harness/workspaces/summaries` | `handlers/workspace-handlers.ts` | — | `components/sidebar/use-workspace-summaries.ts` | — | — |
| M | `_harness/workspaces/inspect` | `handlers/workspace-handlers.ts` | — | `components/workspace-dialogs.tsx` | — | — |
| M | `_harness/workspaces/createScratch` | `handlers/workspace-handlers.ts` | — | `components/QuickStart.tsx` | — | — |
| M | `_harness/workspaces/sizes` | `handlers/workspace-handlers.ts` | — | `components/sidebar/use-workspace-summaries.ts` | — | — |
| M | `_harness/workspaces/cleanupList` | `handlers/workspace-handlers.ts` | — | `components/sidebar/CleanupMergedDialog.tsx` | — | — |
| M | `_harness/workspaces/freeSpace` | `handlers/workspace-handlers.ts` | — | `components/sidebar/CleanupMergedDialog.tsx` | — | — |
| M | `_harness/workspaces/leftoverRemove` | `handlers/workspace-handlers.ts` | — | `components/sidebar/CleanupMergedDialog.tsx` | — | — |
| M | `_harness/workspaces/cleanupLastRun` | `handlers/workspace-handlers.ts` | — | `components/settings/WorktreeCleanupSettings.tsx` | — | — |
| M | `_harness/projects/inspectFolder` | `handlers/workspace-handlers.ts` | — | `components/QuickStart.tsx`, `components/sidebar/AddRepoDialog.tsx`, `components/sidebar/ProjectSettingsDialog.tsx` | — | — |

### Methods with no `handle(` in the daemon

- `_harness/manager/call` — other daemon refs: `manager-routing.ts`

### Entries no client references

- method `_harness/chatStatus/mcpToggle`
- method `_harness/git/diff`
- method `_harness/hosting/accountRemove`
- notification `_harness/plugins/changed`
- method `_harness/sessions/addContext`
- method `_harness/floating/cwd/set`
- method `_harness/projects/reorder`
- method `_harness/project-groups/create`
- method `_harness/project-groups/update`
- method `_harness/project-groups/remove`


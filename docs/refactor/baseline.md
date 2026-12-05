---
type: Research
title: "Refactor baseline: characterization tests"
description: "Phase 0: the golden-master suites that pin today's behaviour of the desktop stores and selectors, of the window's split panes, and of the daemon's protocol stream, how to run and update them, and the deliberate breaks each one caught."
status: stable
tags: [refactoring, testing, baseline]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T18:00:00Z" }
---

# Refactor baseline (phase 0)

Characterization tests pin what the code does now, right or wrong, so a refactor step cannot
change it unnoticed ([approach](../research/refactoring-approach.md), `structured-refactor` skill,
phase 0). They cover what the first steps of the [order of work](../decisions/refactor-order.md)
touch: desktop state first, then the desktop daemon API, then the daemon root and agent ports.

A refactor step leaves every snapshot as it is. A snapshot that changes means behaviour changed:
either the step is wrong, or the change is a feature with its own spec and the snapshot is updated
in that feature's commit, never in a refactor step.

| Suite | Pins | Files | Runs in |
|---|---|---|---|
| 1. Desktop store replay | the stores' state and the requests the window makes, after each step of a scripted daemon conversation | `apps/desktop/tests/baseline/desktop-replay.scenario.ts` (+ `fake-daemon.ts`, `normalise.ts`, `browser-globals.ts`) | `bun test` in `apps/desktop`, through `tests/desktop-baseline.test.ts` |
| 2. Desktop selectors | what the sidebar, tabs and page switcher read from those states | same scenario, the `— selectors` snapshots | same |
| 4. Panes | what each split pane of the window hands its strip, sidebar, drawer and empty pane (its context, the tabs it shows), the tab layout, the window's "current workspace" readers and the requests, after each step on two hosts | `apps/desktop/tests/baseline/panes.scenario.ts` | `bun test` in `apps/desktop`, through `tests/panes-baseline.test.ts` |
| 3. Daemon protocol stream | every message the daemon sends a connected client in scripted scenarios with the fake ACP agent | `packages/daemon/src/protocol-stream.scenario.ts` | `bun test` in `packages/daemon`, through `src/protocol-stream.test.ts` |

# How to run and update

```bash
# as CI does
cd apps/desktop && bun test
cd packages/daemon && bun test

# one suite alone, with readable diffs
cd apps/desktop && ZOMFY_BASELINE=1 bun test ./tests/baseline/desktop-replay.scenario.ts
cd apps/desktop && ZOMFY_BASELINE=1 bun test ./tests/baseline/panes.scenario.ts
cd packages/daemon && bun test ./src/protocol-stream.test.ts

# rewrite the snapshots (only for a behaviour change that has its own spec)
cd apps/desktop && BASELINE_UPDATE=1 bun test ./tests/desktop-baseline.test.ts
cd apps/desktop && BASELINE_UPDATE=1 bun test ./tests/panes-baseline.test.ts
cd packages/daemon && BASELINE_UPDATE=1 bun test ./src/protocol-stream.test.ts
```

Each scenario runs in a child process the `*.test.ts` runner spawns, as
`harness-agent-external.test.ts` already does. In the desktop that is needed because other test
files (`lsp-documents.test.ts`, `host-snapshots.test.ts`) replace `@/session-store`,
`@/daemon-connection` and `@/lib/window-role` with `mock.module`, and bun keeps module mocks for
every later file in the same process. The runner prints the child's output, with the snapshot
diff, when it fails.

# Suite 1 and 2: desktop store replay and selectors

## How it drives the real path

- `fake-daemon.ts` is a `Bun.serve` WebSocket server on `127.0.0.1` that speaks the daemon's
  JSON-RPC. The window connects to it through the browser-preview route of
  `daemon-connection.ts` (`VITE_HARNESS_DAEMON`, `isTauri()` false), so `connectHost`,
  `openConnection`'s handler chain, `harnessRequest`, `sendPrompt`, `requestPermission` and the
  replay buffering all run unchanged. The fake answers requests from handlers the scenario sets,
  sends notifications and requests when told, and records every request the window makes.
- `browser-globals.ts` gives the modules the little browser they need to load: `window` with a
  location (so `WINDOW_ROLE` is `main`), an in-memory `localStorage`, `requestAnimationFrame`.
- Time is fixed with `setSystemTime`, so `beginSend`'s `turnStartedAt` and the "Worked for Ns"
  notice are exact. A step waits for the window with a round trip over the same link
  (`_test/ping`, left out of the snapshots), so every notification sent before it has been handled.
- Stores that can only be read through a hook (`automation-store`, `devices-store`,
  `lib/chat-agents.ts`) are read with `readHook`, a stand-in React dispatcher; no product code
  was changed for the suite.

## Steps and what each pins

After each step three snapshots are taken: `— state` (session-store: hosts, sessions with their
transcripts, terminals, active workspace, front tab per workspace, unread, page flag, editor
tabs; plus the requests the window made in the step), `— other stores` (chat-store, tab layout,
workflow runs, inbox, project catalog, host settings, automations, bots, devices, chat agents) and
`— selectors`.

| Step | Scripted | Pins (desktop-state.md finding) |
|---|---|---|
| 01 | connect: `initialize`, `state/get`, `sessions/list`, `terminals/list`, `terminals/shells` in one batch | the requests a connect makes and their order (todos, interrupted runs, project catalog, bots); the merged session list; translated "New thread" title (S6) |
| 02 | the person selects two threads; `sessions/changed` with working→idle, idle→needs-you, a thread moved to another worktree while in front, a new thread | `unread` from transitions (S6), the front tab following a moved thread, `activeSessionByWorkspace` vs the tab layout's `activeTabId` (S4 front tab) |
| 03 | `session/load` whose reply holds the replay, with a live update sent during the load | replay buffering and splicing (`replayedThrough`), `markLoaded` |
| 04 | streamed `user_message_chunk` (text + image), thinking, agent chunks, `tool_call` with tool name and parent, `tool_call_update` with text and image output, `plan`, `usage_update`, `compaction_update`, `notice`; an update for an unloaded thread | every `applyChatUpdate` field mapping; `usage` in chat-store; the dropped update (S2) |
| 05a–f | `sendPrompt` with an image: working before the daemon says so; a stale idle list while in flight; the daemon reports working, echoes, replies; the turn ends ("Worked for 3s"); a fast turn whose idle list is held and applied by the reply | status writers `beginSend`, `mergeSessions` + `SendsInFlight`, `endSend` (S3) |
| 06 | a prompt reply with `PROMPT_NOT_SENT_REPLY_META` | `sendPrompt`'s revert (S3) |
| 07 | a prompt request that errors | the error notice `sendPrompt` adds |
| 08a–b | `resumeTurn` taken, then refused | `resumeTurn`'s set and revert, and its notice (S3) |
| 09a–d | `session/request_permission`: answered here, answered on another client (`permissions/resolved`), expired by the turn ending; the replies the daemon got | `requestPermission`'s `needs-you` write (S3), card `chosen`, `pendingPermissions` expiry on a transition |
| 10a–d | `terminals/changed`; `createTerminal`'s reply; `closeTerminal`; a broadcast from before the close | three of the `setTerminals` writers, and that the stale broadcast brings the closed terminal back (last write wins) (S4, P3) |
| 11a–d | `workflowRuns/changed` for step 1 and step 2; `resumeWorkflowRun` whose reply is the older run; an interrupted run | two of the workflow-run writers, and that the older reply overwrites the newer broadcast (P3) |
| 12 | `settings/changed`, `automations/changed`, `chatAgents/changed`, `todos/changed`, `projectCatalog/changed`, `devices/changed`, `bots/changed`, `bots/noticesChanged` | each fact store's handler |
| 13a–b | a worktree's thread in front, then `state/changed` without that worktree | `setHarnessState`'s pruning of sessions, active workspace and tabs |
| 14a–b | every page flag set at once, then `closePages(open, 'board')` | the eight page flags in six stores and that nothing but the effect keeps them exclusive (S4) |
| 15 | the link drops with an approval open | host `offline`, the reason text, approvals expired |

## Selectors (suite 2)

For each step: `chatTree` + `chatSections` (sidebar sections, order, folded children; `phaseOf`
at the fixed time with a 6-hour quiet time), `mostPressing`, each thread's phase and
`threadNeedsPerson`, `unread`, `workspaceStatus` per worktree, the front tab per workspace from
both homes (`activeSessionByWorkspace` and the tab layout's focused group and `activeTabId`),
`sidebarWorkspaceId`, `floatingWorkspaceId`, `allProjects`, `allWorkspaces`, and the page flags
as `App.tsx` reads them (`dashboardOpen`, `boardOpen`, tasks, automations, skills, projects,
bots, workflows target).

## Breaks it caught

Each break was made in the source, the scenario run, the failure read, and the file restored with
`git checkout`. Read the first failing snapshot: a failed snapshot stops the rest of its step, so
the steps after it start from a different state and fail too.

| # | Break | File | First failing step | Diff seen |
|---|---|---|---|---|
| B1 | drop `status: "needs-you"` from `requestPermission` | `daemon-connection.ts` | 09 | `"status": "needs-you"` → `"idle"` |
| B2 | reorder: apply a live `session/update` at once during a replay instead of buffering it | `daemon-connection.ts` | 03 | the `" (live)"` agent item moves |
| B3 | field mapping: `toolKind: update.kind ?? 'other'` → `'other'` | `chat-transcript.ts` | 03 | `"toolKind": "read"` → `"other"` |
| B4 | `createTerminal` no longer writes its reply with `setTerminals` | `daemon-connection.ts` | 10 | `t3` missing; front tab and active workspace stay on `s3`/`w1` |
| B5 | `resumeWorkflowRun` no longer upserts its reply | `lib/run-interruptions.ts` | 11 | `currentNodeId` `n1` → `n2`, step 1 `outcome` `null` → `"done"` |
| B6 | selector: `chatSections` sorts oldest first | `lib/chat-list.ts` | 01 `— selectors` (its `— state` and `— other stores` pass) | section order `s3, s1` → `s1, s3` |
| B7 | `endSend` no longer applies what the host reported in flight | `session-store.ts` | 05 | `"status": "idle"` → `"working"` after the fast turn |
| B8 | `beginSend` no longer shows working | `session-store.ts` | 05 | `"status": "working"` → `"idle"` |
| B9 | `resumeTurn` no longer reverts on failure | `chat-actions.ts` | 08 | `turnStartedAt` stays set |
| B10 | a prompt not sent no longer puts the status back | `daemon-connection.ts` | 06 | `"status": "idle"` → `"working"` |

B7 was missed by the first version of the scenario: the status the reply applies was overwritten
by the next list before any snapshot. Steps 05c, 05e and 05f were added for it.

# Suite 3: daemon protocol stream

## How it drives the daemon

`protocol-stream.scenario.ts` builds the daemon's composition root, `createHarnessAgent`, with the
real `WorkspaceManager`, `SessionRegistry` and `TerminalManager` under a temporary `ZOMFY_HOME`
(the runner also points `HOME`, `USERPROFILE`, `CODEX_HOME` and `CLAUDE_CONFIG_DIR` there).
`chat-agent-launch-specs` is mocked so every agent is `acp-fake-agent.fixture.ts` run as `goose`
(ACP, no Codex modes); installed agents and updates are hidden. One git repository plus a second
worktree `side`. A client connects over `ndJsonStream`, sends `initialize` with the
manager-routing capability as the desktop does, answers approvals with the `allow_once` option,
and both directions of the link are tapped line by line. Every thread is removed after each
scenario, so each scenario's broadcasts hold only its own threads.

Each snapshot has three parts:

| Part | Holds |
|---|---|
| `stream` | every message except the `_harness/*/changed` broadcasts, in order, with full params and results |
| `broadcasts` | each broadcast method's payloads, in order |
| `order` | one line per message the daemon itself sends (replies, its own `session/update`s, broadcasts summarised as `[title: status, turn]` or `run status step:outcome`), in one order; only the agent process's own updates are left out, as their place against the daemon's messages is a real race |

| Scenario | Pins |
|---|---|
| connect | `state/get` (full `HarnessState`), `sessions/list`, `terminals/list` |
| create a thread | `sessions/create` → two `sessions/changed` (agent `starting`, `ready`) → reply |
| prompt and stream | two `session/prompt`s: status and title broadcasts, the user echo with `harness/seq`, the agent's chunk with the full Zomfy instructions it was sent, the reply, the turn-end update |
| permission | prompt `ask` → `session/request_permission` → reply → `_harness/permissions/resolved` → broadcasts → reply |
| cancel | prompt `wait`, `session/cancel` → "wound down" chunk → `notice "Stopped"` → idle broadcast → reply `cancelled` |
| title | the first prompt's title, the agent's `session_info_update` title, then `sessions/rename` |
| move | a prompt, `sessions/move` to `side` (notice, `cwd` change), a prompt in the new worktree |
| workflow | `workflows/save`, `workflowRuns/start` of start → Plan (agent) → Build (agent) → end: every `workflowRuns/changed`, the step threads' broadcasts, the step prompts and the verdict reminder turn (the fake agent gives no verdict, so each step takes the reminder-then-`next` path) |

Normalisation: UUIDs and id-like values under `id`/`*Id` keys become `<id:N>` by first
appearance; epoch-ms numbers and ISO dates become `<time>`; the temporary home (every spelling of
it) becomes `<home>` with `/` separators; JSON-RPC ids are dropped and each reply is labelled with
its method; `shells/list` is left out (it reports the machine's shells). Waits are deterministic:
the scenario waits for the agent to be `ready` before recording, and `settle()` waits for 250 ms of
quiet and until each thread's last recorded `seq` reached the client. Workflow polls
(`workflowRuns/list`) are dropped before ids are numbered.

## Breaks it caught

| # | Break | File | Failing scenarios | Diff seen |
|---|---|---|---|---|
| D1 | drop `status: "working"` from the turn-start `sessions.update` | `harness-agent.ts` (`prompt()`) | 6 of 8 (prompt, permission, cancel, title, move, workflow) | `"status": "working"` → `"idle"` in `sessions/changed` and `order` |
| D2 | `publicInfo` also strips `cwd` | `session-registry.ts` | 7 of 8 (every one with a thread) | `"cwd": "<home>/project"` gone from every `SessionInfo` |
| D3 | `apply` keeps the old `cwd` instead of `target.path` | `session-move.ts` | move | `"cwd": "<home>/workspaces/project/side"` → `"<home>/project"` |
| D4 | reorder: the `notice "Stopped"` emit after the idle broadcast in `interrupted()` | `harness-agent.ts` | cancel | in `order`, `⇐ session/update notice "Stopped"` moves after `⇐ sessions/changed [wait: idle]` |

D4 was missed while the snapshot held only `stream` and `broadcasts` (two orders, nothing across
them); `order` was added for it. D3 was also re-run independently before commit.

# Suite 4: panes

Added for the [project panes plan](plan/project-panes.md) (leaf P0), before any of its steps.

## How it drives the real path

Two fake daemons: this computer (projects app with a worktree, docs, a quick-thread folder) and a
WSL host (an app checkout), the second reached through a stand-in for the desktop app's
`start_wsl_daemon`. The real `WorkspaceTabs` and `TabGroupPane` run under a stand-in hook dispatcher
that answers stores with their snapshot and runs effects after each render (cleanups are not run), with
no DOM: the scenario reads the elements they return and records, per pane, the props handed to
`TabStrip` (`context`, the tabs shown), `PaneSidebar`, `ToolDrawer` and `EmptyPane`. A pin is run the way
its button runs it: `usePinnedLeaves(context)`, then the leaf's `run`.

## Steps and what each pins

Updated at plan leaf P6c (2026-12-06) to [project panes](../specs/project-panes.md): each pane keeps the
project stored with it, shows all its tabs and opens a thread by the three-step rule; the snapshots
changed in that commit, by design. What each step pinned before is in the table's last column. At P9 the
sidebar's open-pane marks became the panes' project keys (`local:p1`, `none`) and step 12b's front tab
changed (closing a tab brings the pane's most recently shown tab forward); every pane's values stayed.

| Step | Does | Pins now | Pinned before P6c |
|---|---|---|---|
| 01–02 | connect; open an app thread | an empty pane of No project; the pane taking app | the pane following its front tab |
| 03 | open a docs thread in the same pane | the focused pane opening docs, the app tab staying (rule step 3) | the pane turning to docs and hiding app |
| 04 | open the app thread again | its open tab coming to the front, the pane staying docs (step 1) | app's set coming back |
| 05 | split the docs thread to the right | the new pane taking its front tab's project | two panes, two workspaces |
| 06 | default terminal pin in the left pane | the shell in the pane's tools folder | the shell in the front tab's folder |
| 07 | connect WSL; its shell pin | a WSL terminal tab in the pane, which keeps its project (problem 1 of the [decision](../decisions/projects-open-as-panes.md), fixed) | the pane turning to the WSL folder |
| 08 | a browser tab in front | nothing changing about the pane | the pane keeping its last set |
| 09–10 | a quick thread; the New thread tab from docs, then with No project | the focused pane opening No project, its tabs staying | the no-project set |
| 11–11b | preview a worktree thread; the default terminal pin there | no app pane, so the focused pane opening app; the tools folder and the shell in the worktree (`w2`) | the preview taking the pane |
| 12–12b | close the front tab twice | the tools folder going back to the app thread last in front (`w1`); since P9 the pane's most recently shown tab (the New thread tab) coming to the front | a browser tab keeping the worktree's set |
| 13 | docs popped out, then back | its tabs leaving the window and coming back into the focused pane | the same |
| 14 | split docs to the right, focus the app pane, open another docs thread | the thread opening in the docs pane, which takes the focus (step 2) | (added at P6c) |
| 15 | a WSL terminal in front of the app pane, then `terminal.new` | a shell in the pane's tools folder (`w1`, this computer), not the WSL folder | (added at P8c; the window's front workspace would give `w9`) |

## Breaks it caught

Before P6c (the code they broke is the v1 rule, replaced at P6c and deleted at P9):

| # | Break | File | First failing step |
|---|---|---|---|
| P-B1 | a front tab with no set no longer keeps the pane's last set | `lib/pane-context.ts` | 12b |
| P-B2 | a shell opens in the host's default folder, not the pane's | `components/tab-layout/NewTabMenu.tsx` | 11b |
| P-B3 | the last set wins over the front tab's | `lib/pane-context.ts` | 03 |
| P-B4 | a popped-out workspace stays in the window's tabs | `session-store.ts` | 13 |

P-B1 and P-B2 were missed by the first version: the pane was on a main checkout, where the host's
default folder is the same, and the last set equalled the most recent tab's. Steps 11b and 12b were
added for them.

## Gaps

- No pop-out window or floating panel is rendered (`WINDOW_ROLE` other than `main`); step 13 pins only
  what the main window does. Dragging tabs, the `+` quick pick's tree and dialogs, restoring a saved
  layout, the pane sidebars' own state and the keyboard are not driven.
- Effect cleanups are not run, so a pane that goes away keeps its entry in the module-level last-set and
  published-set maps for the rest of the scenario.

# Time added

| Package | Before | After |
|---|---|---|
| `apps/desktop` `bun test` | 4.8 s | 6.7 s (the scenario itself ≈1.1 s, plus the child process); 5.2 s on 2026-12-05 with suite 4 (its scenario ≈1.2 s) |
| `packages/daemon` `bun test` | 290.7 s | 304.7 s (the runner alone 12–17 s; both runs on a loaded machine) |

# Gaps

- `sendPrompt`'s other revert (the host cannot be reached at all) is not scripted: it needs the
  connect itself to fail, which the fake daemon does not do yet.
- `setTerminals` writers in `lib/hosting-accounts.ts`, `lib/ssh-connections.ts`,
  `lib/terminal-command-run.ts`, `continueChatInTerminal` and `openClaudeSignIn`, and the
  workflow-run writers in components (`NativeChatComposer.tsx`, `NewTabDialogs.tsx`,
  `WorkflowRunMerge.tsx`, `WorkflowsPage.tsx`) are not driven; they call the same store functions
  the scenario pins.
- `setHarnessState` from `RelaySetupDialog.tsx` and `lib/project-add-completion.ts`, remote hosts
  (WSL, SSH), several hosts at once, a dashboard or workspace window (`WINDOW_ROLE` other than
  `main`), restored snapshots from `localStorage` and the saved layout are not covered.
- Selectors are called as `ChatList.tsx` calls them, but the filtering inside the component
  (workflow and bot threads, the floating workspace, search) is not; nor is `projectGroups`.
- No screen baselines: React components are not rendered.
- The `useOnePageAtATime` effect is not run; step 14 pins the flags without it.
- Daemon: only ACP agents (no Claude SDK or Codex adapter streams), no terminals over the
  protocol, no reconnect or `session/load` replay, no `_harness/manager/call`, one client only;
  workflow human, check and review steps and run worktrees are not covered.
- The daemon snapshot holds the host label `Windows` and platform `win32`; it matches CI
  (`windows-latest`) but not a Linux or macOS machine.

---
type: Research
title: "Mikado graph: features/threads/ owns thread records and transcripts"
description: "Phase 4 plan for the first refactor goal: what broke when the goal was tried naively at 8454ffb, each break as a named prerequisite, the graph down to leaves that keep everything green, the order to run them and how many branches and workers it takes."
status: draft
tags: [refactoring, desktop, state, mikado]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
sources:
  - { id: design, resource: "../to-be/design.md", title: "Zomfy's target structure, sections 4-5" }
  - { id: client-state, resource: "../../decisions/refactor-client-state.md", title: "Decision: one owner per piece of client state" }
  - { id: desktop-structure, resource: "../../decisions/refactor-desktop-structure.md", title: "Decision: feature folders, daemon API, event bus" }
  - { id: as-is-state, resource: "../as-is/desktop-state.md", title: "Desktop as-is: client state" }
  - { id: rules, resource: "../rules.md", title: "Refactor rules in CI" }
---

# Goal

**G: `features/threads/` owns thread records and transcripts.** The to-be
([design](../to-be/design.md) sections 4–5, [decision](../../decisions/refactor-client-state.md)):

- `features/threads/{ui,model,api}/index.ts`, imported from outside only through `features/threads/index.ts`;
- `model/threads-store.ts`: thread records, written only by daemon events, with one `pendingSend` per
  thread instead of the window writing `status`;
- `model/transcript-store.ts`: transcripts keyed by thread id, appended per chunk;
- components subscribe to one thread (or a selector with equality), not to the whole list;
- `session-store.ts` keeps none of this.

# How the graph was found

Mikado method on a throw-away branch from `development` at `8454ffb` (deleted; no product code kept).

**Round 1, naive goal.** Two new stores (`threads-store`, `transcript-store`) were written, then
`sessions` was removed from `StoreState`, `items`/`loaded` from `Session`, and `mergeSessions` …
`markLoaded` from `session-store.ts`. Results:

| Check | Result |
|---|---|
| `tsc --noEmit` (desktop) | **314 errors in 52 files**: 102 `Property 'sessions' does not exist`, 20 `'items'`, 2 `'loaded'`, 13 missing exports (`updateSession` ×5, `addSession` ×2, `mergeSessions`, `markLoaded`, `beginSend`, `endSend`, `appendText`, `upsertTool`), the rest implicit `any` that follow from them. Worst files: `daemon-connection.ts` 36, `session-store.ts` 29 (its own layout code), `manager/manager-tool-runner.ts` 28, `chat-actions.ts` 19, `ThreadView.tsx` 13, `workspace-tab-model.ts` 12 |
| `bun test` (desktop) | **581 pass, 0 fail**: no unit test covers thread state in `session-store`. The only net is the replay suite on `test/refactor-baseline` (not merged) |
| `bun run arch:check` | 2 new R8 violations: the new stores import types from `session-store.ts` |

Sources of breaks found by reading the failing code:

| Break | Where | Count |
|---|---|---|
| Readers of the list | `getState().sessions` 45 sites / 23 files; `useStore((s) => s.sessions)` 13 files (whole-list subscribers); `useStore((s) => s.sessions.…)` 11 sites / 6 files; mixed selectors and `state.sessions` ~20 sites / ~10 files | ~50 files |
| Readers of transcripts | `.items` / `.loaded` through `Session`; `ThreadView.tsx` 12 sites | 9 files, 22 sites |
| Writers through `updateSession` | `chat-actions.ts` 11, `daemon-connection.ts` 7, `chat-transcript.ts` 5, `session-store.ts` 5, `chat-rename-archive.ts` 4, `chat-seen.ts` 1; some write status and items in one call | 33 sites |
| Window writes of `status` | `beginSend`/`endSend`, `sendPrompt` (2 reverts), `requestPermission` (`needs-you`), `resumeTurn` (set and revert) | 7 sites, 3 files |
| Other optimistic record writes | rename and archive (+ revert), `setSessionOptions`/`setAgentOption` (+ revert), `noteChatSeen` | 4 files |
| Reactions inside `mergeSessions`/`removeSession` | status transitions (`onSessionTransition`, 4 listeners), `unread`, the "Worked for Ns" notice, a moved chat taking the front tab along, carrying open chats into window tabs, `activeSessionByWorkspace` on remove | 2 functions |
| Layout code reading threads | `workspaceOfKnownTab`, `selectWorkspace`, `focusTab`, `previewSession`, `selectSession` | 5 functions in `session-store.ts` |
| Host events pruning threads | `forgetHost`, `setHarnessState` (deleted worktree) | 2 functions |
| Restore from snapshot | `restoredHosts`, `restoredSessions`, `saveSessionsSnapshot` (`lib/host-snapshots.ts`) | 1 module |
| Daemon link writes threads | `daemon-connection.ts` calls 10 thread writers and handles `requestPermission` | 1 file |

**Round 2, prerequisites tried alone** (each on the same throw-away branch, then reverted):

| Try | Result | Became |
|---|---|---|
| Move `ChatImage`, `ThreadItem`, `HostId` and a new `ThreadRecord` to `features/threads/model/types.ts`, re-exported from `session-store.ts` | typecheck green; arch:check: **new R8 violation** `session-store.ts → features/threads/model/types.ts`, because R8's store pattern matches every file in `features/*/model/` (its comment says `*-store.ts`) | L1, then L2 |
| R8 store pattern narrowed to `features/*/model/*-store.ts` | arch:check green | L1 |
| Read API `features/threads/model/threads.ts` backed by `session-store` (`getThreads`, `getThread`, `useThreads`, `useThread`, `getTranscript`) | typecheck green | L4 |
| Regex codemod rewriting `getState().sessions`, `useStore((s) => s.sessions…)` onto it | **39 files rewritten, 24 errors left**: 16 unused `getState`/`useStore` imports, 6 `readonly Session[]` vs `Session[]`, 2 mixed selectors (`FloatingWorkspace.tsx`, `status-bar-segments.tsx`) | L5 (API returns `Session[]`; a ts-morph codemod removes unused imports) |
| Same codemod on `daemon-connection.ts` | **new R5 violation** `daemon-connection.ts → features/threads/index.ts` | daemon-connection stays on `session-store` until L15/L16 move its thread code out |

# Graph

Goal at the top, leaves at the bottom. `L` = leaf or step (one branch each), `N` = grouping node.

```mermaid
graph TD
  G["G: features/threads/ owns thread records and transcripts"]
  N1["N1: session-store keeps no thread state"]
  N2["N2: features/threads runs on its own stores"]
  N3["N3: every read goes through features/threads"]
  N4["N4: every write goes through the threads write API"]
  N5["N5: records written only by daemon events"]
  N6["N6: cross-store reactions out of session-store"]
  N7["N7: components subscribe per thread"]

  G --> N1
  G --> N7
  N1 --> L20["L20 Remove Dead Code + Move Type: drop sessions/items/loaded from session-store (contract)"]
  L20 --> L18["L18 Branch by Abstraction 4: switch to the new stores"]
  L20 --> N7
  L18 --> N2
  N2 --> N3
  N2 --> N4
  N2 --> N5
  N2 --> N6
  N2 --> L17["L17 Branch by Abstraction 3: threads-store + transcript-store (unused)"]
  N7 --> L19b["L19b Replace whole-list subscribers with useThread / selectors"]
  L19b --> L19a["L19a Add Parameter: equality in createExternalStore.use"]
  L19b --> L5a
  L19b --> L5b
  L19b --> L5c

  N3 --> L5a["L5a Move readers: lib/, chat-*, manager/ (codemod)"]
  N3 --> L5b["L5b Move readers: sidebar, inbox, status bar, palette (codemod)"]
  N3 --> L5c["L5c Move readers: native-chat, ThreadView, right sidebar, tab layout (codemod)"]
  N3 --> L6["L6 Move transcript readers to getTranscript / useTranscript"]

  N4 --> L8["L8 Move Module: chat-transcript.ts into app/, beside thread-events.ts"]
  L8 --> L7["L7 Split Phase: updateSession into updateThreadRecord + updateTranscript"]
  L8 --> L15
  L20 --> L8b["L8b Move Module: transcript updates from app/ into features/threads/model"]
  L8b --> L18

  N5 --> L16["L16 Move Function: thread actions out of daemon-connection into features/threads/api"]
  N5 --> L11["L11 Parallel Change: optimistic overlay for rename/archive/options/seen"]
  L16 --> L15["L15 Branch by Abstraction 1-2: thread notifications through an event bus"]
  L16 --> L10
  L16 --> L16a["L16a Branch by Abstraction 2: host state, host forgetting, auto-resume through the bus"]
  L16 --> L16b["L16b Move Function: turn-end expiry of asks into app/; dev hook out of daemon-connection"]
  L16 --> L16c["L16c the manager's call to the window off daemon-connection (decision D7)"]
  L10["L10 Parallel Change: needs-you as a pending ask, not a status write"] --> L9["L9 Parallel Change: pendingSend replaces status writes"]
  L10 --> L6
  L9 --> L7
  L9 --> L9a["L9a Move Function: workspaceStatus out of session-store into features/threads"]
  L11 --> L11a["L11a Move pure derivations out of session-store first (as L9a)"]
  L15 --> L7
  L11 --> L7

  N6 --> L12["L12 Extract Function + Move: mergeSessions reactions into app/thread-reactions"]
  N6 --> L13["L13 Move Function: thread-aware navigation out of session-store into app/"]
  N6 --> L14["L14 Move Function: host pruning of threads into an app/ coordinator"]
  N6 --> L14b["L14b Move Function: bots-store's thread lookups into an app/ coordinator"]
  L14b --> L4

  L5a --> L4
  L5b --> L4
  L5c --> L4
  L6 --> L4
  L7 --> L4
  L12 --> L4
  L13 --> L4
  L14 --> L4
  L17 --> L2
  L4["L4 Branch by Abstraction 1: features/threads read API over session-store"] --> L3b["L3b Baseline suite reads threads through the API"]
  L4 --> L2["L2 Move Type: thread types to features/threads/model/types.ts"]
  L3b --> L3["L3 Merge test/refactor-baseline"]
  L2 --> L1["L1 Fix rule: R8 store pattern (done)"]
```

# Nodes

"Baseline n" = step n of the replay suite `apps/desktop/tests/baseline/desktop-replay.scenario.ts` on
`test/refactor-baseline` (01 connect … 15 link drops). Every step's gate also includes `bun run
typecheck`, the desktop's `bun test` and `bun run arch:check`.

| Id | Refactoring | Files | Codemod | Verified by | Depends on |
|---|---|---|---|---|---|
| L1 | Fix the rule: R8's store pattern is `session-store.ts`, `stores/*-store.ts`, `features/*/model/*-store.ts`. **Done** in `chore/tighten-arch-rules` (folded into the R8 tightening) | `.dependency-cruiser.cjs` | no | arch:check green with L2's trial | — |
| L2 | **Done** (`HostId` went to `features/projects/model/types.ts`, the projects context, not threads). Move Type: `ChatImage`, `ThreadItem`, new `ThreadRecord` to `features/threads/model/types.ts`; `session-store.ts` re-exports them (expand) | `session-store.ts`, new `types.ts` | no (one file) | typecheck, arch:check (tried: green) | L1 |
| L3 | **Done**. Merge the characterization suite (`test/refactor-baseline`, commit `f98bbfe`) | `apps/desktop/tests/baseline/*` | — | its own run | — |
| L3b | **Done**. Change the suite's `storeState()`/`selectors()` to read threads through the L4 API and build the same `sessions` shape, so snapshots survive the move. Snapshot files must not change | `tests/baseline/desktop-replay.scenario.ts` | no | snapshots byte-identical | L3, L4 |
| L4 | **Done**. Branch by Abstraction 1: `features/threads/model/selectors.ts`, the read API over `session-store` (`getThreads`, `getThread`, `useThreads`, `useThread`, `getTranscript`, `useTranscript`, `subscribeThreads`), returning `Session[]`; it imports only readers (`getState`, `useStore`, `subscribeStore`), as R8 allows a selector module. `features/threads/{index,model/index,api/index,ui/index}.ts` name their exports (no `export *`, R7) | new files | no | typecheck, arch:check (R8 selector rules) | L2 |
| L5a | **Done**. Branch by Abstraction 2: readers in `lib/`, `chat-*.ts`, `side-chat-actions.ts`, `manager/` onto the API | ~15 files | **yes** (ts-morph; regex trial rewrote 39 files across L5a–c) | baseline 01–04, 13; typecheck | L4 |
| L5b | **Done**. Same for `components/sidebar`, `inbox`, `status-bar`, `CommandPalette`, `AgentDashboard`, `layout-preview` | ~15 files | **yes** | baseline 02, 13, selectors snapshot | L4 |
| L5c | Same for `native-chat/`, `ThreadView.tsx`, `right-sidebar/`, `tab-layout/`, `FloatingWorkspace`, `WorkspaceWindow`, `workflows/`, `bots/`, `automations/` | ~20 files | **yes** + ~10 mixed selectors by hand | baseline 02–04, 09, 14 | L4 |
| L6 | Branch by Abstraction 2 for transcripts: `.items`/`.loaded` readers onto `getTranscript`/`useTranscript` | 9 files, 22 sites (`ThreadView.tsx` 12) | no (varied shapes) | baseline 03, 04, 09 | L4 |
| L7 | **Done** (`appendText`/`upsertTool` moved into `chat-transcript.ts` first, so `session-store.ts` shrinks; codemod `scripts/codemods/split-update-session.ts`). Split Phase: `updateThreadRecord(id, patch)` and `updateTranscript(id, change)` defined **in `session-store.ts`**, which owns the state until L18 (a non-selector model file may not write another store, R8); split the 33 `updateSession` sites, mixed ones into two calls in one `batchUpdates`; then remove `updateSession` (contract). L18 moves both writers into the new stores and rewrites their importers by codemod | `chat-actions.ts`, `daemon-connection.ts`, `chat-transcript.ts`, `chat-rename-archive.ts`, `chat-seen.ts`, `side-chat-actions.ts`, `session-store.ts` | partly (pure `items:` writes) | baseline 04–09 | L4 |
| L8 | **Done** (`app/transcript-updates.ts`; usage updates in `app/chat-usage-events.ts`, started in `main.tsx`; `latestTurnEnd` moves along and goes to the threads model with L16). Move Module (decision D4): `chat-transcript.ts` (`applyChatUpdate`, notices, `appendText`/`upsertTool`) to `app/`, beside `app/thread-events.ts`, which calls it once L15 has taken the call out of `daemon-connection.ts`. An `app/` coordinator may write `session-store` and `chat-store`; a non-selector file in `features/threads/model/` may not (R8), and `daemon-connection.ts` may not import `features/` (R5): a re-export from the old path would only hide that edge. `usage_update` (a write to `chat-store`) moves to its own receiver on the bus. `latestTurnEnd`, a pure read, goes to the threads model, exported through `index.ts`, once `daemon-connection.ts` no longer calls it | `chat-transcript.ts`, `app/thread-events.ts`, `ThreadView.tsx` (one import) | **yes** (ts-morph `move`) | baseline 03, 04, 12 | L7, L15 |
| L8b | **Done** (`features/threads/model/transcript-updates.ts`, exported as `applyChatUpdate` through the feature's `index.ts`; it imports only the threads model. `app/thread-events.ts` stays in `app/`: it still writes session-store (`batchUpdates`), reads it (`getState`) and calls `app/thread-reactions`). Move Module: the transcript updates from `app/` into `features/threads/model/`, once they write only the threads stores | the moved module, `app/thread-events.ts` | **yes** | baseline 03, 04 | L18 |
| L9a | **Done** (decision D5). Move Function: `workspaceStatus`, the only value in `session-store.ts` derived from the thread list alone, to `features/threads/model/status.ts` (no store behind it), so L9's new state fits the size budget; importers by `scripts/codemods/move-named-imports.ts` (two codemods merged into it afterwards) | `session-store.ts`, `features/threads/model/status.ts`, `CommandPalette.tsx`, `sidebar/WorkspaceBoard.tsx`, `sidebar/WorkspaceCard.tsx`, `manager/manager-tool-runner.ts` | **yes** | baseline 02, 13; unit test | L4 |
| L9 | **Done** (`lib/pending-send.ts`; `pendingSends` in session-store until L18; a resume is a pending send that holds no reports; a send the host did not take puts back what was pending before it, as the reverts did). Parallel Change: a `pendingSend` per thread replaces `SendsInFlight` and the window's status writes; shown status (`working` while a send is pending and the daemon has not reported the turn) is computed in the read API, so readers do not change. `beginSend`/`endSend`/`resumeTurn` set and clear `pendingSend`; the two reverts in `sendPrompt` and the one in `resumeTurn` go. Unit tests ported from `lib/sends-in-flight` | `session-store.ts`, `daemon-connection.ts`, `chat-actions.ts`, `lib/sends-in-flight.ts`, `features/threads/model/` | no | baseline 05, 06, 07, 08; new unit tests | L7 |
| L10 | **Done** (decision D6). Parallel Change: `requestPermission` stops writing `status`; the ask becomes a pending entry (`startAsk` in `lib/pending-send.ts`, kept in `pendingSends`) that shows `needs-you`, with the turn clock it found, until the host's next report of any kind, exactly as the status write did (a query on the open approval would drop needs-you as soon as the ask is answered, before the host reports: a behaviour change, snapshot 09b). A send under the ask carries on beneath it; `finishSend` (app/thread-reactions) reports a change from whatever was shown. Room in `session-store.ts`: `shownTitle` moved to `lib/thread-title.ts` | `daemon-connection.ts`, `session-store.ts`, `lib/pending-send.ts`, `lib/thread-title.ts`, `app/thread-reactions.ts` | no | baseline 05–09, 15 (unchanged); unit tests | L9 |
| L11 | **Done** (`lib/thread-overlay.ts`; `overlays` in session-store until L18; a revert writes the old value into the overlay, as it wrote it into the record; any host report of the thread clears its overlay). Parallel Change (decision D1): one optimistic overlay per thread (`pending: { title?, archived?, options?, seenAt? }`), kept apart from the daemon's facts; a field's overlay clears when the daemon reports that field. Replaces the record writes in rename, archive, options and seen | `chat-rename-archive.ts`, `chat-actions.ts`, `chat-seen.ts`, `session-store.ts` | no | baseline 02; new unit tests | L7 |
| L11a | **Nothing to move** (L9a and L10 had taken the last pure functions about threads; room came from removing dead layout code instead). Move Function (decision D5): before L11 adds the overlay to `session-store.ts`, move out pure derivations of the thread list that remain, as L9a did; if none is left, stop and report | `session-store.ts`, the threads model, importers | **yes** | as the moved code's | L4 |
| L12 | **Done** (no hook: a hook session-store calls would be a run-time registry that hides a session-store → app/ cycle, rule tightening item 5. The coordinator is the entry point instead: `applySessionList`, `removeThread` and `finishSend` in `app/thread-reactions.ts`, which `daemon-connection.ts` and `chat-actions.ts` call until L15's `app/thread-events.ts` does; `mergeSessions`, `removeSession` and `endSend` only store; `onSessionTransition` moved with it; session-store no longer imports settings-store, R8 25 → 24). Extract Function + Move Function: from `mergeSessions`/`removeSession`, the transitions (`onSessionTransition`), `unread` marks, the "Worked for Ns" notice, the front tab following a moved chat, carrying open chats into window tabs and the front tab after a removal, into `app/thread-reactions.ts`, run on a "thread list applied (prev, next)" hook | `session-store.ts`, new `app/thread-reactions.ts`, `agent-notifications.ts`, `lib/tray-sync.ts`, `chat-actions.ts` | no | baseline 02, 04, 05, 13; unread and frontTab in the selectors snapshot | L4 |
| L13 | **Done** (`app/thread-navigation.ts`: `selectWorkspace`, `previewSession`, `selectSession`, and `openInColumn`/`placePane`, whose main-window case is `selectWorkspace`; session-store keeps the pane writers `openPaneColumn`/`placePaneBeside`, a layout-only `focusTab`, and readers of its two callback slots, which stay where they are so the R1 baseline keeps its keys. No re-export from session-store first: it would be a session-store → app/ cycle, so the codemod moved all importers in the same commit (27 files). Three files over budget gained an import line; each gave up a real piece first: `trigger-labels.ts`, `openBotHomeFile`, `app/workspace-start.ts`). Move Function: `previewSession`, `selectSession`, `selectWorkspace`, `focusTab` and `workspaceOfKnownTab` from `session-store.ts` to the coordinator `app/thread-navigation.ts`, which reads threads and layout and writes layout (re-exported from `session-store.ts` first, then importers moved by codemod, ~35 files). No injected resolver: a callback installed at run time to dodge an import is forbidden without an accepted decision (rule tightening, item 5) | `session-store.ts`, new `app/thread-navigation.ts`, importers | **yes** (import rewrite) | baseline 02, 14 | L4 |
| L14 | **Done** (`app/host-reactions.ts` keeps the names `forgetHost` and `setHarnessState`, so importers only changed their import (codemod `move-named-imports.ts`); session-store's host writers are now `removeHostEntry` and `updateHarnessState`, and `removeSessions(ids)` replaced `removeSession`). Move Function: `forgetHost` and `setHarnessState` stop filtering `sessions`; the coordinator `app/host-reactions.ts` prunes a forgotten host's threads and a deleted worktree's threads on the same calls (until L18 it writes `session-store`, after it the threads store) | `session-store.ts`, new `app/host-reactions.ts`, `daemon-connection.ts`, `RelaySetupDialog.tsx`, `lib/project-add-completion.ts` | no | baseline 13, 15 | L4 |
| L15 | **Done** (`daemon/events.ts` with `DaemonEvents`; `app/thread-events.ts`, started in `main.tsx` before any host connects; events: the thread list (broadcast and at connect), `session/update`, a replayed transcript, an approval asked, settled or orphaned; a dropped link reaches threads as its approvals settling; R11's type test and two source rules at `error`). Branch by Abstraction 1–2 for the daemon link: the typed bus `daemon/events.ts` (rule R11 in [rules](../rules.md): one `DaemonEvents` map from protocol types, `on<E>(event, handler)`, no string names or `any`) carries `_harness/sessions/changed`, `session/update`, the session list at connect, `requestPermission` and "link dropped"; `daemon-connection.ts` publishes instead of calling thread writers; the coordinator `app/thread-events.ts` subscribes (it moves into `features/threads/model/` after L18, once it writes only threads stores). Must not add a `daemon-connection → features/` edge (R5). **Adds R11's guards**: `daemon/events.typecheck.ts` with `@ts-expect-error` for an unknown event, a wrong payload and an `any` handler, and the source rule against a second bus | `daemon-connection.ts`, new `daemon/events.ts`, `daemon/events.typecheck.ts`, `app/thread-events.ts`, `scripts/arch/source-rules.ts` | no | baseline 01–05, 09, 15; arch:check R5 not above 9; the type test | L7 |
| L16 | **Done** (D8: `features/threads/api/requests.ts` with `createSession`, `cancelTurn`, `answerPermission`, `requestCloseThread`, and `transcripts.ts` with `ensureSessionLoaded`, `reloadSessionTranscript`, `resyncTranscripts`; `sendPrompt` and `closeSession` in `app/thread-actions.ts`; the link keeps `promptSession`, `cancelSession`, `replaySession`; `latestTurnEnd` in the threads model; event `host/connected` added, `permission/orphaned` removed; R5 9 -> 8; `daemon-connection.ts` 771 -> 616 lines). Mikado round 2026-12-04, below; shape decided, D8. Move Function: `sendPrompt`, `cancelTurn`, `answerPermission`, create, load and close of a thread from `daemon-connection.ts`: the requests and the thread's own writes (pending send, new thread, notices) to `features/threads/api/`, exported through `index.ts`; what reacts across features (the status change `finishSend` reports, the front tab `removeThread` moves, the inline terminals a closed thread takes along) stays in an `app/` coordinator that calls the api, because `app/thread-reactions` imports `features/threads` and an api importing it closes a cycle (R1). Load keeps the link-level part (replay buffering racing live updates) in the daemon layer, which publishes `session/replayed`; the reload after a reconnect becomes a subscriber of a "host connected" event. `latestTurnEnd` goes to the threads model (D4). No re-export from `daemon-connection.ts`: importers move by codemod | `daemon-connection.ts`, new `features/threads/api/*.ts`, an `app/` coordinator, importers | **yes** (move-named-imports) | baseline 05–09; arch:check R1 and R6 not up | L15, L10, L16a–c |
| L16a | **Done** (events `_harness/state/changed`, `host/forgotten`, `_harness/sessions/autoResumed`; receivers `app/host-events.ts` and `app/thread-events.ts`). Branch by Abstraction 2, as L15: `_harness/state/changed` and the state at connect, a host the person disconnects, and `autoResumed` published on the bus; `app/host-reactions` and `agent-notifications` subscribe | `daemon-connection.ts`, `daemon/events.ts`, `app/host-reactions.ts`, `agent-notifications.ts`, `main.tsx` | no | baseline 01, 13, 15 | L15 |
| L16b | **Done** (the link's `expirePermissions` is exported and called from `app/thread-events.ts`; the dev hook is split: the link's own functions stay in `daemon-connection.ts`, `selectWorkspace` is added by `app/thread-navigation.ts`, `runManagerTool` waits for L16c; moving the whole hook to `main.tsx` would have imported `harnessRequest` there, R6). Move Function: "a turn that ended expires its asks" (`onSessionTransition` in `daemon-connection.ts`) into an `app/` coordinator calling a daemon-layer `expireAsks(sessionId)`; the dev hook `window.__harness` (which names `selectWorkspace` and `runManagerTool`) out of `daemon-connection.ts` into `main.tsx`'s dev branch | `daemon-connection.ts`, `app/`, `main.tsx` | no | baseline 09 | L15 |
| L16c | **Done** (D7 d: `daemon/window-requests.ts`, extracted from `daemon-connection.ts` first, holds the approvals and the manager calls a host waits on; event `_harness/manager/call` on the bus; `manager/manager-calls.ts`, started in `main.tsx`, runs the tool and answers through `answerManagerCall`; a closed link fails its pending calls as it expires its approvals; `runManagerTool` added to the dev hook by `manager/`; characterized first by replay step 14m; R1 cycles 23 -> 18). The manager's call (`MANAGER_METHODS.managerCall`, a request the daemon makes of the window and waits on) leaves `daemon-connection.ts`, whose handler imports `manager/manager-tool-runner` (which reads `features/threads`). Needs decision D7 | `daemon-connection.ts`, `daemon/`, `manager/` | no | baseline 12; manager tests | D7 |
| L17 | Branch by Abstraction 3: `model/threads-store.ts` (records + `pendingSend` + overlay, restored from `lib/host-snapshots`) and `model/transcript-store.ts` (keyed by thread, append per chunk) on `createExternalStore`, with unit tests; not wired yet | new files | no | new unit tests | L2 |
| L14b | **Done** (`app/bot-chats.ts`: `showChatWhenKnown`, `startBotChat`, `openBot`; the request stays in bots-store as `createBotChat`, since a new file may not import `harnessRequest` (R6); `LOCAL_HOST` moved to the projects context first, so bots-store imports nothing of session-store; the two composers' bot-mention code became `askMentionedBot` first, so the move fits the size budget; codemod `scripts/codemods/move-named-imports.ts`). Move Function: the two functions of `stores/bots-store.ts` that read the thread list (`getState().sessions`: whether a bot's chat is known, and a bot's newest chat) move to an `app/` coordinator (decided 2026-12-03). A store may not read another store (R8), and pointing them at the threads read API would only hide that edge; the bots store's R8 baseline entry to `session-store.ts` goes with them | `stores/bots-store.ts`, new `app/` module, their callers | no | baseline 12; arch:check R8 count down by one | L4 |
| L18 | **Done on `refactor/l18-switch-threads-stores`** (before it: hosts named on every thread request; the daemon link asks thread/wanted instead of reading the list; the store kit gained batchUntilFrame so chunks still draw once a frame. `Session` became `ThreadRecord` here, a part of L20). Branch by Abstraction 4: the read API, write API and `thread-events.ts` switch to the new stores; `session-store` stops being written for threads | `features/threads/model/*` | no | **all 15 baseline steps unchanged**; a preview: stream a turn, approve, send while idle | L5a–c, L6, L8, L11–L17, L14b |
| L19a | Add Parameter: `createExternalStore().use(select, equal?)` with a shallow-equal helper | `stores/external-store.ts` | no | unit test | — |
| L19b | Replace the 13 whole-list subscribers with `useThread(id)`, `useTranscript(id)` or a selector with equality | 13 files (`useStore((s) => s.sessions)`) | no | baseline 02–04; React profiler in a preview: one chunk re-renders only its transcript | L5a–c, L19a |
| L20 | **Done on `refactor/l20-contract`**: session-store's re-exports and the `Session` alias went (`ThreadRecord` by codemod, scripts/codemods/session-store-reexports.ts); `HostId` and `LOCAL_HOST` moved to the daemon layer (decision below, scripts/codemods/host-id-to-daemon.ts); seven files over budget gave up a unit each first; R8's baseline 23 -> 11. Remove Dead Code + Move Type: delete `sessions`, `items`, `loaded`, `mergeSessions` … `markLoaded`, `SendsInFlight`, the re-exports; `Session` becomes `ThreadRecord` (+ transcript where needed) by codemod over its type importers; lower the arch baselines | `session-store.ts`, type importers | **yes** (type rename) | all baseline steps; arch:check; `bun run arch:baseline` diff only removes | L18, L19b |

# Order of the leaves

The critical path is L1 → L2 → L4 → L7 → L9a → L9 → L10 → L15 → L16 → L18 → L20 (11 branches in a row).
Everything else runs beside it:

| Wave | Leaves (one branch each) | Parallel? |
|---|---|---|
| 0 | L3 (merge the baseline suite), L1, L19a | yes; L3 must land before anything below |
| 1 | L2 | — |
| 2 | L4, then L3b; L17 | L17 beside L4 |
| 3 | L5a, L5b, L5c, L6, L12, L13, L14, L7 | yes, in two or three lanes (below) |
| 4 | L9a, L9, L11a, L11, L19b | L9a/L9/L11a/L11 in the write lane, L19b in the read lane |
| 5 | L10, then L15, then L8, then L16 | serial: all edit `daemon-connection.ts` or its callers |
| 6 | L18, then L8b, then L20 | serial |

Lanes, so two lanes never touch the same file:

- **Read lane**: L5a → L5b → L5c → L6 → L19b (many files, mostly codemod).
- **Write lane**: L7 → L9a → L9 → L11a → L11 → L10 → L15 → L8 → L16 (`daemon-connection.ts`, `chat-actions.ts`, `chat-transcript.ts`); L8b after L18.
- **Reaction lane**: L12 → L13 → L14 → L14b (`session-store.ts` layout code, new `app/` modules), then L17.

L5 batches and L13 both touch `session-store.ts` importers; L13 only rewrites `selectSession`/
`previewSession` imports, so it goes after L5c in the same file set or rebases on it.

# Branches and workers

- **28 branches**: L1, L2, L3b, L4, L5a, L5b, L5c, L6, L7–L18, L8b, L9a, L11a, L14b, L19a, L19b, L20, plus L3's own merge.
- **3 workers at most** (read, write and reaction lanes) from wave 3; the rest is one worker.
- The person merges each branch; each is small enough for its gate to judge it fully.

# Mikado round for L16 (2026-12-04)

Tried on `refactor/l16-thread-actions-api` from `refactor/integration` at `742473d`, then reverted:

| Try | Result |
|---|---|
| `features/threads/api/send.ts` with `sendPrompt`'s shape (imports `session-store`, `daemon-connection`, `app/thread-reactions`), exported through `features/threads/index.ts` | `bun scripts/arch/rules.ts`: **8 new R1 value cycles** (`app/thread-reactions`, `app/host-reactions`, `app/thread-navigation`, `app/transcript-updates`, `agent-notifications`, `manager-tool-runner` → `features/threads/index.ts`, `daemon-connection` → `app/thread-reactions`) |
| The same without `app/thread-reactions` (only `session-store` and `daemon-connection`) | **7 new R1 cycles**: `daemon-connection.ts` itself still imports six modules that reach `features/threads` |

`daemon-connection.ts`'s imports that reach `features/threads`, and what each is for:

| Import | Used for | Becomes |
|---|---|---|
| `app/thread-reactions` | `finishSend`, `removeThread` (L16's own functions); `onSessionTransition` (asks expire when a turn ends) | gone with L16; L16b |
| `app/transcript-updates` | `latestTurnEnd` in `sendPrompt` | threads model with L16 (D4) |
| `app/host-reactions` | `setHarnessState` (notification, connect), `forgetHost` (disconnect) | L16a |
| `agent-notifications` | `notifyAutoResumed` | L16a |
| `app/thread-navigation` | `selectWorkspace` in the dev hook only | L16b |
| `manager/manager-tool-runner` | the manager's call to the window, and the dev hook | L16c (D7) |

# Decisions

| # | Question | Options | Recommendation |
|---|---|---|---|
| D1 | The window also writes a thread's title, archived flag, options and `seenAt` before the daemon confirms (L11) | a) one optimistic overlay per thread, cleared by the daemon's fact; b) allow these four writes as local actions in the threads model | **Decided 2026-12-03: a** |
| D2 | Codemods for L5, L8, L13, L16, L20 | a) add `ts-morph` as a root dev dependency (own commit); b) regex scripts + typecheck as the gate | **Decided 2026-12-03: a** (added in `chore/tighten-arch-rules`) |
| D3 | L1 changes a CI rule | approve the narrowed R8 pattern | **Decided 2026-12-03: approved**, with R8 tightened further ([decision](../../decisions/refactor-rule-tightening.md)) |
| D4 | L8 as first planned (into `features/threads/model/`, old path re-exporting) breaks R8 (the module writes `session-store` and `chat-store`) and R5 (`daemon-connection.ts` imports it), and the re-export would hide the R5 edge | a) after L15, first into `app/` beside `thread-events.ts`, into the threads model after L18, `usage_update` to its own receiver; b) keep the order and accept the violations | **Decided 2026-12-04: a** |
| D8 | L16's shape after its Mikado round | a) `features/threads/api/` holds only requests and writes to the thread itself; cross-feature reactions stay in `app/` coordinators that call the api; no temporary re-export from `daemon-connection.ts`, importers rewritten by codemod; b) as first planned (everything into the api, re-exported meanwhile) | **Decided 2026-12-04: a** |
| D7 | The daemon asks the window to run a manager tool and waits for its answer (L16c) | a) a typed request table beside the bus with one responder per method, by an ADR; c) wait for the manager's own feature; d) the pattern approvals already use: the daemon layer keeps the call pending and publishes it on the bus with a `requestId`, the manager subscribes and answers through a daemon-layer function | **Decided 2026-12-04: d**, no rule change and no new ADR (a, needing an exception and a one-off registration, was withdrawn: a rule that needs something special to be kept points at a design problem) |
| D6 | L10 as a query on the open approval changes what shows between the answer and the host's next report (snapshot 09b) | a) the query, as a spec'd behaviour change; b) keep the behaviour: the ask as a pending entry like `pendingSends`, cleared by the host's next report | **Decided 2026-12-04: b**; a refactor step does not change behaviour |
| D5 | L9 and L11 add state to `session-store.ts`, which is over its size budget and may not grow (R10) | a) first move the pure derivations of the thread list out of it into the threads feature (L9a, L11a); b) wait for the reaction lane to shrink it | **Decided 2026-12-04: a**; room is made by moving, never by squeezing |

# Decided during the work

- **2026-12-04, where a host id lives (L20, option A).** Removing session-store's re-exports showed that
  `daemon-connection.ts` imported `HostId` and `LOCAL_HOST` from `features/projects`, a dependency the
  re-export had hidden from R5. A host id names the daemon a link connects to, so `HostId` and
  `LOCAL_HOST` belong to the daemon layer (`apps/desktop/src/daemon/hosts.ts`), and features import them
  from there like any other; the projects context keeps the hosts' state (their list, how each link is
  doing). No rule changed. L2 had put them in `features/projects`; that was the mistake this corrects.

# Not covered here

- The 16 ms chunk batching (`batchUntilFrame`) can go once transcripts are their own store; that is a
  performance change, measured separately after L19b.
- Stored translated titles (`shownTitle`) stay as they are; turning them into a selector is the
  derived-state goal (P9), not this one.
- `unread` stays in `session-store` (moved by L12's reaction only); its move to the daemon's `seenAt`
  is its own goal.
- **Follow-up: exports nobody uses, older than this goal.** Found while removing the moves' leftovers and
  left alone: `HostedTerminal`, `ConnectionState`, `focusedPaneSidebarKey` and `paneSidebarWorkspaceId` in
  `session-store.ts`, and the re-export of `sessionOptionLabels` in
  `components/native-chat/NativeChatSessionOptionPicker.tsx`.
- **Follow-up: `app/thread-events.ts` into `features/threads/model/`.** L8b kept it in `app/` because it
  still reaches outside the threads feature:
  - it reads `session-store` (`getState().rememberedHosts`, to restore the last session's threads) and
    wraps its writes in `session-store`'s `batchUpdates`, which no longer batches anything of the
    threads' own stores;
  - a host's thread list goes through `app/thread-reactions` (`applySessionList`), which reacts in the
    layout and in `session-store` (unread marks, the front tab following a moved chat, carrying open
    chats into the window's tabs, the "Worked for Ns" line);
  - an ended turn expires the daemon link's asks (`expirePermissions`, from `onSessionTransition`), and
    the main window says an auto-resume (`agent-notifications`).
  To move, the threads model would apply the list and publish what changed (an event of its own, or the
  typed bus), and `app/thread-reactions` and the other reactions would subscribe to it; the restore
  would take its host list as a parameter from `app/`. Not part of this goal.

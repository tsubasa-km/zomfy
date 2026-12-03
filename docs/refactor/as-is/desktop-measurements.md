---
type: Research
title: "Desktop as-is: import graph, hotspots and change coupling"
description: "Measured structure of apps/desktop/src at 21a5399: fan-in and fan-out, import cycles with their members, folder- and area-level edges, churn hotspots and files that change together."
status: draft
tags: [architecture, refactoring, desktop, measurements]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T04:40:00Z" }
---

# Desktop measurements (as-is)

Phase 1 of the [refactoring process](../../research/refactoring-approach.md). Everything here is
measured; nothing is a recommendation. The component view built on these numbers is
[desktop-components.md](desktop-components.md); client state is [desktop-state.md](desktop-state.md).

**How it was measured** (commit `21a5399`, 2026-12-03; reproducible):

```bash
bun scripts/arch/import-graph.ts apps/desktop --top 30
bun scripts/arch/hotspots.ts apps/desktop --name desktop --days 60 --min-shared 5
bun scripts/arch/hotspots.ts --days 60 --min-shared 8     # cross-package pairs
```

Output lands in `.arch-out/` (not committed). Tests (`*.test.ts(x)`) are excluded throughout;
translation files are excluded from hotspots. The area grouping in the last sections uses the
path rules listed in [desktop-components.md](desktop-components.md#how-files-were-grouped).

# Size

| Measure | Value |
|---|---|
| Modules (`.ts`/`.tsx`, no tests) | 627 |
| Lines | 88,740 |
| Internal import edges | 3,154 (170 type-only, 14 dynamic) |
| Imports of `@zomfy/protocol` | 267 files |
| Cycles, all imports | 4 (largest 28 modules) |
| Cycles at load time (no type-only, no dynamic) | 2 (largest 26 modules) |
| Non-merge commits touching the desktop, 60 days | 532 |
| `src-tauri/src/*.rs` (container level only) | 9 files, 2,627 lines; 12 `invoke` commands used from 27 TS files |

Largest folders (files / lines): `lib/` 116 / 9,947 · `components/native-chat/` 73 / 8,690 ·
`components/right-sidebar/` 50 / 8,167 · `components/editor/` 47 / 7,732 · `components/sidebar/`
36 / 6,612 · `stores/` 35 / 3,715 · `components/tab-layout/` 34 / 5,555 · `components/workflows/`
33 / 5,522. `lib/` is the largest folder and has no inner structure beyond `lsp/`,
`syntax-highlighting/`, `file-icons/` and `terminal-themes/`.

# Fan-in (files importing a module)

| Module | Fan-in | of which type-only | Lines | Commits 60d |
|---|---|---|---|---|
| `src/i18n/i18n.ts` | 318 | 0 | 61 | — |
| `src/session-store.ts` | **244** (39% of 627) | 74 | 1,161 | 73 |
| `src/lib/utils.ts` | 174 | 0 | 11 | — |
| `src/daemon-connection.ts` | **137** (22%) | 0 | 830 | 52 |
| `src/components/ui/button.tsx` | 132 | 0 | 63 | — |
| `src/stores/settings-store.ts` | 59 | 4 | 300 | 32 |
| `src/stores/external-store.ts` | 44 | 0 | 32 | — |
| `src/components/sidebar/workspace-visibility.ts` | 36 | 0 | 59 | — |
| `src/components/terminal/TuiAgentIcon.tsx` | 34 | 0 | 134 | — |
| `src/keybindings/keybinding-registry.ts` | 30 | 0 | 145 | — |
| `src/stores/app-overlay-store.ts` | 28 | 0 | 92 | — |
| `src/stores/tab-layout-store.ts` | 26 | 1 | 591 | 14 |
| `src/components/tab-layout/workspace-tab-model.ts` | 23 | 5 | 430 | 20 |
| `src/lib/chat-agents.ts` | 23 | 0 | 69 | — |
| `src/stores/sidebar-store.ts` | 21 | 0 | 256 | — |
| `src/chat-actions.ts` | 20 | 0 | 394 | 21 |
| `src/stores/project-catalog-store.ts` | 18 | 0 | 218 | — |
| `src/stores/bots-store.ts`, `workflow-runs-store.ts`, `workflows-store.ts` | 17 each | — | 158 / 39 / 35 | — |

Reading: `i18n`, `utils` and `ui/button` are leaf utilities (fan-out 0–2) and their fan-in is
harmless. `session-store.ts` and `daemon-connection.ts` are not leaves: they have fan-out 15 and 20,
change in 73 and 52 commits, and sit in import cycles (below). What the 244 importers take from
`session-store.ts` is broken down per export in [desktop-state.md](desktop-state.md#who-uses-what-of-session-storets);
`harnessRequest` alone accounts for 109 of the 137 importers of `daemon-connection.ts`
([desktop-daemon-connection.md](desktop-daemon-connection.md)).

# Fan-out (modules a file imports)

| Module | Fan-out | Lines | Commits 60d |
|---|---|---|---|
| `src/App.tsx` | 52 | 200 | 46 |
| `src/components/ThreadView.tsx` | 42 | 514 | 48 |
| `src/components/workflows/WorkflowsPage.tsx` | 38 | 1,002 | 28 |
| `src/components/native-chat/NativeChatComposer.tsx` | 34 | 461 | 43 |
| `src/components/tab-layout/TabGroupPane.tsx` | 31 | 326 | 34 |
| `src/components/editor/TextFileEditor.tsx` | 28 | 677 | 8 |
| `src/components/sidebar/ChatList.tsx` | 28 | 516 | 29 |
| `src/components/tab-layout/NewTabMenu.tsx` | 24 | 784 | 17 |
| `src/components/sidebar/NewWorkspaceDialog.tsx` | 24 | 472 | — |
| `src/components/right-sidebar/FileExplorer.tsx` | 23 | 688 | 13 |
| `src/daemon-connection.ts` | 20 | 830 | 52 |

The high fan-out files are the same files that churn most (next section): views that pull a feature
together from many stores and helpers rather than from one feature module.

# Cycles

Four strongly connected components. The two marked *load time* exist with type-only and dynamic
imports removed, so they are real module-initialisation cycles.

| # | Size | Load time? | Members (all `src/`) | What closes it |
|---|---|---|---|---|
| 1 | 28 (26 at load time) | yes | `components/TerminalView.tsx`, `components/ThreadView.tsx`, `components/bots/BotChatHeader.tsx`, `components/native-chat/{NativeChatApprovalCard, NativeChatCodeBlock, NativeChatComposer, NativeChatInlineTerminal, NativeChatMarkdown, NativeChatNextStepsCard, NativeChatPathCode, NativeChatPromptOrigin, NativeChatSubagentRun, NativeChatToolGroup, NativeChatTranscriptRow, NativeChatTranscriptRows}.tsx`, `components/right-sidebar/{AgentPanel, SideChatPanel, SourceControl}.tsx`, `components/right-sidebar/session-panel/ConnectorsSection.tsx`, `components/right-sidebar/source-control/split-open.ts`, `components/tab-layout/{keep-unchanged-tabs, tab-drag, tab-group-commands, workspace-tab-model}.ts`, `components/tab-layout/workspace-panels.tsx`, `components/terminal/terminal-instances.ts`, `lib/chat-after-send.ts`, `lib/link-routing.ts` | Chat views → tab commands (`workspace-tab-model.ts`, `tab-group-commands.ts`) → panel registry (`workspace-panels.tsx`) → views of every panel (chat, side chat, source control, terminal) → back to chat. Chat, tab layout, terminal, right sidebar and bots form one component. |
| 2 | 13 | yes | `daemon-connection.ts`, `lib/chat-agents.ts`, `lib/run-interruptions.ts`, `manager/manager-tool-runner.ts`, `components/workflows/WorkflowStartConfirm.tsx`, `stores/{automation, bots, devices, host-settings, inbox, project-catalog, workflow-experiments, workflow-runs}-store.ts` | `daemon-connection.ts` imports each store to deliver its notification; each store imports `harnessRequest` back from `daemon-connection.ts`. |
| 3 | 4 | no (type edges) | `session-store.ts`, `stores/sidebar-store.ts`, `stores/workflows-store.ts`, `lib/host-snapshots.ts` | `session-store.ts` imports both stores at runtime; they import `HostId` back as a type. |
| 4 | 2 | — | `i18n/ja/relay-setup-prompt.ts`, `lib/relay-setup-prompt.ts` | A translation file and the module it translates import each other. |

# Folder-level edges

Imports between top-level folders of `src/` (`src` = files directly in `src/`):

| From → To | Imports | Note |
|---|---|---|
| `components` → `lib` | 439 | |
| `components` → `src` | 294 | mostly `session-store`, `daemon-connection`, `chat-actions` |
| `components` → `i18n` | 286 | |
| `components` → `stores` | 260 | |
| `lib` → `src` | 59 | helpers depend on the central store |
| `src` → `components` | 35 | upward: root modules reach into views |
| `lib` → `stores` | 35 | |
| `stores` → `src` | 34 | stores depend on `session-store` / `daemon-connection` |
| `lib` → `components` | 21 | upward: helpers reach into components |
| `manager` → `components` | 4 | |
| `stores` → `components` | 3 | upward |

There is no layer order: `lib` imports `components` (21) and `components` imports `lib` (439);
`stores` imports `src` (34) and `src` imports `stores` (27).

# Hotspots (commits in 60 days × lines)

| File | Commits 60d | Lines | Score |
|---|---|---|---|
| `src/session-store.ts` | 73 | 1,161 | 84,753 |
| `src/daemon-connection.ts` | 52 | 830 | 43,160 |
| `src/components/workflows/WorkflowsPage.tsx` | 28 | 1,002 | 28,056 |
| `src/components/ThreadView.tsx` | 48 | 514 | 24,672 |
| `src/components/tab-layout/ToolDrawer.tsx` | 32 | 639 | 20,448 |
| `src/components/native-chat/NativeChatComposer.tsx` | 43 | 461 | 19,823 |
| `src/components/sidebar/ChatList.tsx` | 29 | 516 | 14,964 |
| `src/components/tab-layout/NewTabMenu.tsx` | 17 | 784 | 13,328 |
| `src/manager/manager-tool-runner.ts` | 18 | 643 | 11,574 |
| `src/components/tab-layout/TabGroupPane.tsx` | 34 | 326 | 11,084 |
| `src/components/workflows/WorkflowInspector.tsx` | 17 | 610 | 10,370 |
| `src/components/sidebar/SessionRow.tsx` | 26 | 393 | 10,218 |
| `src/stores/settings-store.ts` | 32 | 300 | 9,600 |
| `src/App.tsx` | 46 | 200 | 9,200 |
| `src/components/right-sidebar/FileExplorer.tsx` | 13 | 688 | 8,944 |

Translation files churn too (excluded above): `i18n/ja/shell.ts` 60 commits, `pages.ts` 43,
`chat.ts` 43: 146 file-commits, more than any code file, because the UI strings of all features
sit in these three files.

# Change coupling

Files committed together (degree = shared commits / average commits of the two, as code-maat).

**Inside the desktop**

| File A | File B | Shared | Degree |
|---|---|---|---|
| `daemon-connection.ts` (52) | `session-store.ts` (73) | 21 | 34% |
| `App.tsx` (46) | `session-store.ts` (73) | 16 | 27% |
| `components/settings/settings-navigation.ts` (28) | `stores/settings-store.ts` (32) | 14 | 47% |
| `components/ThreadView.tsx` (48) | `components/native-chat/NativeChatComposer.tsx` (43) | 14 | 31% |
| `components/ThreadView.tsx` (48) | `session-store.ts` (73) | 13 | 21% |
| `components/WorkspaceTabs.tsx` (18) | `session-store.ts` (73) | 11 | 24% |
| `components/Sidebar.tsx` (24) | `session-store.ts` (73) | 11 | 23% |
| `keybindings/app-commands.ts` (11) | `keybindings/keybinding-definitions.ts` (14) | 10 | 80% |
| `components/WorkspaceColumns.tsx` (19) | `components/WorkspaceWindow.tsx` (16) | 10 | 57% |
| `chat-actions.ts` (21) | `components/ThreadView.tsx` (48) | 10 | 29% |
| `components/native-chat/NativeChatComposer.tsx` (43) | `daemon-connection.ts` (52) | 10 | 21% |
| `chat-transcript.ts` (15) | `session-store.ts` (73) | 9 | 20% |
| `components/sidebar/ChatList.tsx`, `SessionRow.tsx`, `tab-layout/TabGroupPane.tsx` | `session-store.ts` | 9 each | 17–18% |

`session-store.ts` is in 10 of the top 30 desktop pairs: a change to the chat, the sidebar, the tabs
or the app shell usually also edits the central store.

**Across packages**

| Desktop file | Other package file | Shared | Degree |
|---|---|---|---|
| `session-store.ts` (73) | `packages/daemon/src/harness-agent.ts` (97) | 17 | 20% |
| `daemon-connection.ts` (52) | `packages/daemon/src/harness-agent.ts` (97) | 16 | 21% |
| `components/workflows/WorkflowInspector.tsx` (17) | `packages/protocol/src/workflows.ts` (24) | 13 | 63% |
| `components/workflows/WorkflowsPage.tsx` (28) | `packages/protocol/src/workflows.ts` (24) | 13 | 50% |
| `components/workflows/WorkflowsPage.tsx` (28) | `packages/daemon/src/workflow-engine.ts` (33) | 12 | 39% |
| `components/workflows/WorkflowRunView.tsx` (18) | `packages/daemon/src/workflow-engine.ts` (33) | 11 | 43% |
| `App.tsx` (46) | `packages/daemon/src/harness-agent.ts` (97) | 10 | 14% |
| `daemon-connection.ts` (52) | `packages/protocol/src/index.ts` (41) | 9 | 19% |
| `components/ThreadView.tsx` (48) | `packages/daemon/src/harness-agent.ts` (97) | 9 | 12% |

Workflow views are coupled to the daemon's engine and the protocol at 39–63%: the workflow model is
effectively shared across three packages and changes as one unit.

# By area

Areas are groups of files by what the person does (rules in
[desktop-components.md](desktop-components.md#how-files-were-grouped)). Commits are summed per file.

| Area | Files | Lines | File-commits 60d |
|---|---|---|---|
| chat (composer, transcript, chat actions) | 112 | 12,921 | 546 |
| editor and files | 76 | 12,645 | 169 |
| tab layout, panes, drawer, floating panel | 62 | 9,259 | 364 |
| sidebar (thread and project list) | 41 | 7,152 | 280 |
| workflows | 39 | 5,793 | 223 |
| settings | 27 | 4,773 | 178 |
| app shell (App, palette, status bar, keybindings, tour) | 35 | 4,627 | 207 |
| source control and checks | 25 | 4,584 | 79 |
| terminal | 34 | 3,467 | 87 |
| unassigned shared helpers (`lib/`, `shared/`, `hooks/`, loose components) | 41 | 2,948 | 87 |
| projects and hosts | 26 | 2,771 | 71 |
| right sidebar shell and session panel | 25 | 2,650 | 73 |
| automations / inbox and tasks / bots | 5 / 10 / 11 | 1,298 / 1,267 / 1,194 | 23 / 36 / 20 |
| remote devices (phone pairing, relay) | 6 | 1,115 | 12 |
| dev tools (`dev/`) / manager (`manager/`) | 5 / 5 | 1,118 / 920 | 12 / 25 |
| `session-store.ts` / `daemon-connection.ts` | 1 / 1 | 1,162 / 831 | 73 / 52 |

# Not measured

- Cyclomatic complexity (only lines are used as the size measure).
- Render counts and subscription cost; [desktop-state.md](desktop-state.md) counts subscriptions
  statically instead.
- Runtime call graphs: who calls what is counted from imports and named import specifiers.
- `src-tauri` internals beyond file sizes and the list of `invoke` commands.

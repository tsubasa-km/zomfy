---
type: Research
title: "Mikado graph: a split area opens a project (panes and windows side)"
description: "Agreed phase 4 plan for points 2-6 of the projects-open-as-panes decision: the goal, what the naive try showed, the graph down to small named leaves (behaviour-preserving steps first, then the behaviour changes behind the project-panes, pane-sidebars, new-tab-menu-and-pins and open-in-new-window specs), each with its check, the rules that ratchet it, and what it needs from the thread-place plan."
status: stable
tags: [refactoring, desktop, panes, tabs, windows, mikado]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes, with its follow-up decisions" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
  - { id: design, resource: "/refactor/to-be/design.md", title: "Zomfy's target structure, sections 4-5" }
  - { id: rules, resource: "/refactor/rules.md", title: "Refactor rules in CI, R12" }
  - { id: specs, resource: "/specs/project-panes.md", title: "Spec: project panes" }
---

# Goal

**G: every split area of every window is a project pane.** From the
[decision](../../decisions/projects-open-as-panes.md), points 2–6, and the draft specs
[project panes](../../specs/project-panes.md), [pane sidebars](../../specs/pane-sidebars.md),
[new tab menu and pins](../../specs/new-tab-menu-and-pins.md) and
[open in new window](../../specs/open-in-new-window.md):[^decision]

- a pane's project is stored in its layout; nothing works out the pane's project or tab set from the
  front tab;
- its header row, `+`, pins, commands and sidebar read the pane's own value: its project, and the
  tools' folder (the folder of the project's thread last in front, worked out from the pane's own tabs);
- a pane shows all its tabs, other projects' marked; each project remembers its tabs;
- opening a thread finds or makes a pane of its project;
- every window is a split tree of panes with Zomfy's title bar, saved by window;
- one owner: `features/layout/model` ([design](../to-be/design.md) section 5, "one split tree").[^design]

The data side (a thread's explicit project and host; Workspace → Worktree/Folder) is the other lane's
plan, `plan/thread-place.md`. [Interfaces](#what-this-plan-needs-from-thread-place) lists what this one
needs from it.

# What the naive try showed

On a scratch copy of `development` at `7228b398` (reverted at once, nothing kept): deleting
`lib/pane-context.ts`, `components/tab-layout/PaneContext.tsx` and `WINDOW_WORKSPACE_ID` gives 8 type
errors in 6 files. They are missing-module errors that stop the checker there; the
[as-is map](../as-is/panes-and-windows.md) measures the rest: 48 files and 188 references read the pane's
or the window's workspace, 6 pane tools read a window-level one, 2 R1 callback slots and an
effect-synced copy (`paneWorkspaces`) exist only for the front-tab rule, and three split models live
side by side.[^as-is] So the goal is not one change: the pane value has to exist (and be read) before its
source can change.

# Graph

`P` = panes, `W` = windows, `V` = vocabulary; one branch each. Green leaves (no prerequisites) at the
bottom.

```mermaid
graph TD
  G["G: every split area of every window is a project pane"]
  N1["N1: a pane's project is stored, read through one value"]
  N2["N2: the pane's tools act on it"]
  N3["N3: every window is the same"]
  N4["N4: the front-tab machinery is gone"]

  G --> N3
  G --> N4
  G --> V1["V1 Rename (codemod): pane-side 'workspace' names"]
  N4 --> P9["P9 Remove Dead Code (contract): sets, usePaneSet, setTabSetResolver, paneWorkspaces copy"]
  P9 --> N2
  N2 --> P8a["P8a header row: PaneHeader (Extract Component + new)"]
  N2 --> P8b["P8b other-project tab mark"]
  N2 --> P8c["P8c + and pins act on the pane's project"]
  N2 --> P8d["P8d sidebar shows the pane's project"]
  N2 --> P7["P7 opening a thread finds or makes its project's pane"]
  P8a --> P6c
  P8b --> P6c
  P8c --> P6c
  P8d --> P6c
  P7 --> P6c
  P7 --> I2(["thread-place: projectOfThread"])
  P6c["P6c Branch by Abstraction 3: usePane reads the stored project"] --> N1
  N1 --> P6a["P6a Parallel Change (expand): layout v2 + migration"]
  N1 --> P6b["P6b project memory store"]
  N1 --> P4["P4 Move Module: UsageLimitsSegment to status-bar"]
  P6a --> I1(["ProjectRef (projects context)"])
  P6a --> P0
  P6a --> X1(["R12 exception for the migration file (accepted 2026-12-06)"])
  P4 --> P3["P3 Introduce Parameter Object: one pane value (Branch by Abstraction 1)"]
  G --> P1b["P1b Move Module (codemod): the layout stores into features/layout"]
  P1b --> W3
  P1b --> P6c
  P6c --> P1a["P1a Move Function: session-store's layout operations out (editor tabs done; the rest with P6c)"]
  P1a --> P0["P0 Characterization tests"]
  P3 --> P0
  W3 --> P2["P2 session-store paneTree/columns (still read: a prerequisite of W3)"]
  P10["P10 header project menu and New thread tab per pane"] --> P8a
  G --> P10

  N3 --> W5["W5 Remove Dead Code (contract): WINDOW_WORKSPACE_ID, poppedOut"]
  W5 --> W4["W4 pane windows: split tree, open-in-new-window sources, closing returns tabs"]
  W4 --> W3["W3 Parallel Change: layouts keyed by window, migrated"]
  W4 --> P6c
  W3 --> W1["W1 Move Function: one window factory"]
  W4 --> W2["W2 Zomfy's title bar on every pane window"]
  W2 --> W1
  N3 --> W6["W6 floating panel as one project pane"]
  W6 --> P6c
  V1 --> P9
  V1 --> W5
  V1 --> I3(["thread-place: Workspace rename landed"])
```

# Agreed

The person agreed the plan and its specs on 2026-12-05 with the decision's follow-up decisions, and
accepted R12 at the baselines below; R12 is in `bun run arch:check` from the rules commit, before any
leaf moves code ([rules](../rules.md#r12-a-pane-acts-on-its-project)).

# Changed on 2026-12-06

Accepted by the person after trying P1 and P4 (the decision's follow-up section and
[rules](../rules.md#r12-a-pane-acts-on-its-project)):

- **P1 is split.** Moving the layout stores behind `features/layout/index.ts` would hide session-store's two
  store-to-store imports from R8 (a re-export through an index), and importing their inner paths would
  break R7. So **P1a** first moves session-store's layout operations out, until session-store imports
  neither layout store; then **P1b** moves the stores. No rule changes. The pure model modules
  (`pane-context`, `pane-tree`) do not move: they are deleted at P9 and W3.
- **P4 no longer replaces the six readers**: each differs from today in a corner (a quick thread or the
  New thread tab in front, an empty pane), so each moves to the leaf whose spec defines it: `TabGroupPane`'s
  empty-pane fallback and `workspace-tab-model`'s `activeWorkspaceId` to P6c and P9, `terminal-commands`,
  `use-tab-keyboard` and `pane-split-commands` to P8c (the keyboard acts on the focused pane). P4 is now
  the move of `UsageLimitsSegment`, the status bar's usage meter, from `components/right-sidebar/` to
  `components/status-bar/`, where it belongs; its R12 entry goes with it.
- **P1b waits for P6c and W3** (accepted 2026-12-06, ordering only): session-store keys the front tab by
  `WINDOW_TABS` and wires `setTabScopeResolver` and `seedWindowLayout` at start-up, so it stops importing
  the layout stores only once P6c moves the front tab into the panes and W3 keys layouts by window. The
  first group of P1a (editor tabs) is done; its other groups (`showNewChat`'s `showChat`, the drawer marks
  in `setTerminals`, the right sidebar's operations) go with P6c.
- **P6a's migration may read the old front tab.** R12 accepts an `// arch-exception:` naming the accepted
  decision in the saved-layout migration file only.

# Leaves

Behaviour-preserving steps first (P0, P1a, P1b, P3, P4, W1); the behaviour changes after them are each behind a
draft spec, which turns `in-progress` with its first leaf. "Preview" is a seeded preview in slot 7
compared with `development` the way the threads goal was checked (screenshots, pixel diff where the
change should show nothing).

| Leaf | Named step | What | Check | Rules |
|---|---|---|---|---|
| **P0** | Characterization tests (**done on `refactor/p0-pane-characterization`**: suite 4 of the [baseline](../baseline.md#suite-4-panes)) | Pin today's pane behaviour: for fixture layouts (one pane; two panes of two projects; a browser tab in front; a quick thread; hidden sets), the set and shown tabs of each pane; where each `+` leaf opens; what `previewSession`/`selectSession` do. Prove each fails on an injected break. The fixtures are reused by P6a's migration tests | new tests fail on the break, pass on `development` | — |
| **P1a** | Move Function, one commit per group (**editor tabs done on `refactor/p1a-layout-ops-out`**: `app/editor-tabs.ts`; **the rest done on `refactor/p1b-layout-stores-to-feature`**: the right sidebar's operations to `app/right-sidebar.ts`, the drawer terminals' marking to `app/terminals.ts`, a new chat's tab opened by its caller, `WINDOW_TABS` to `lib/window-role.ts` beside `WINDOW_ID`; the start-up wiring went with W3a and C1; session-store imports no layout store, `R8-stores-do-not-import-stores` 10 → 8) | session-store's layout operations move to `app/` coordinators, so session-store imports neither layout store: the right sidebar's (`setRightSidebar`, `toggleActivePaneSidebar`, `focusedPaneSidebarKey`); the editor preview tab's (`previewEditorTab`, `keepEditorTab`, `openUntitledEditor`, `setEditorDirty`); the tab-layout writes inside `showNewChat` (`showChat`) and `setTerminals` (`setTabMeta` for drawer terminals); and the window's start-up wiring (`setTabScopeResolver`, `seedWindowLayout`). Callers' imports by codemod | panes and replay baselines byte-identical, tests | `R8-stores-do-not-import-stores` 11 → 9 |
| **P1b** | Move Module (`scripts/codemods/move-module.ts`), after P6c and W3 (**done on `refactor/p1b-layout-stores-to-feature`**: `tab-layout-store`, `layout-tree`, `layout-groups` and `pane-sidebar-store` are in `features/layout/model/`, reached from outside through `features/layout/index.ts`, which names each export; `dev/perf-hook.ts` imports its modules statically, since main.tsx loads it only in a profiling build, so `R1-no-dynamic-import` goes from 23 to 16; `stores/pane-windows-store.ts` and `stores/start-tab-store.ts`, added since, stay in `stores/` for now) | `stores/tab-layout-store.ts`, `stores/layout-tree.ts` (its split tree, extracted 2026-12-06 to keep the store in its size budget) and `stores/pane-sidebar-store.ts` into `features/layout/model/`; outside imports through `features/layout/index.ts` (no store imports them by then); `components/tab-layout/PaneContext.tsx` stays (it imports session-store, which would reach it back through the index) | typecheck, tests, both baselines byte-identical; the ratchet follows the moves | R7 |
| **P2** | (tried 2026-12-06) | `paneTree` and `columns` are still read: a project card dropped on a pane (`pane-drop.ts`), a window coming back (`workspace-window.ts`) and `setPoppedOut`'s choice of the next workspace. They go with W3, not before | — | — |
| **P3** | Introduce Parameter Object (Branch by Abstraction 1) (**done on `refactor/p3-pane-value`**, with an Extract Module of `new-tab-terminal.tsx` to keep `NewTabMenu.tsx` in its size baseline) | `usePane(windowKey, groupId)` returns one `PaneValue` (`{ key, project, toolsFolder, set }`), still computed by today's `usePaneSet` (`toolsFolder` is today's context); `TabStrip`, `NewTabMenu`, `PinnedTabButtons`, `PaneSidebar`, `EmptyPane` take `pane` instead of `workspaceId` / `context` strings | tests, P0, preview pixel diff = 0 | — (R12 is in CI from the rules commit) |
| **P4** | Move Module (codemod) (**done on `refactor/p4-usage-meter-to-status-bar`**) | `components/right-sidebar/session-panel/UsageLimitsSegment.tsx` to `components/status-bar/`: it is the status bar's usage meter and reads the window's front workspace on purpose; its R12 entry goes with it (the other five readers move to P6c, P8c and P9) | tests, both baselines | `R12-pane-tools-read-pane-project` 6 → 5 |
| **W1** | Move Function (**done on `refactor/w1-window-factory`**: `openAppWindow` in `features/layout/windows.ts`; the rule is at 0 and `error`) | the two `new WebviewWindow(` calls (`lib/workspace-window.ts`, `lib/dashboard-window.ts`) into one window factory in `features/layout/windows` | tests, `new-window-target.test.ts` | `R12-one-window-factory` 1 → 0 |
| **P6a** | Parallel Change, expand (**done on `refactor/p6a-layout-migration`**: `migrateLayouts`, pure, with `layout-migration.test.ts`; reading and writing the v2 key is wired at P6c) | layout v2: `PaneLayout.project` (`ProjectRef \| null`), read from v2, else migrated from v1 by a pure function (spec: [migration](../../specs/project-panes.md#migration-of-saved-layouts)) in `features/layout/model/layout-migration.ts`, the one file where R12 accepts an `// arch-exception: docs/decisions/projects-open-as-panes.md` (it reads the front tab once, as the spec says); nothing reads it yet | migration unit tests on P0's fixtures, including hidden sets and a browser tab in front | — |
| **P6b** | Introduce store (**done on `refactor/p6b-project-memory`**: in memory only; it is saved with the layouts through tab-layout-store at P6c, as there is no `shared/persistence` yet and R9 allows `localStorage` nowhere else) | `features/layout/model/project-memory`: last tabs per project, filled by the migration (hidden sets) and when a pane leaves a project or closes | unit tests | R8 (no store imports a store) |
| **P6c** | Branch by Abstraction 3 (switch) (**done with P7 on `refactor/p6c-pane-holds-project`**: `app/pane-projects.ts`; v2 layouts, `shared/persistence` for the project memory and the layouts (R9 30 → 29); suite 4's snapshots updated) | `usePane` returns the stored project and the tools' folder (the pane's project's thread last in front, from `recentTabIds`, else the main checkout on the last used host); the pane shows all its tabs; new tabs from `+` join the pane; the empty pane offers the pane's project instead of the window's last workspace (`TabGroupPane`'s `sidebarWorkspaceId`). Ships with P7 in one release, so opening a thread keeps working | P0 updated where the spec says so, preview of two and three panes | — |
| **P7** | spec: open a thread (**done with P6c**) | `previewSession`, `selectSession` and the Inbox/search/notification paths: its tab → a pane of its project → the focused pane opens its project, keeping its tabs | unit tests of the three cases, preview | — |
| **P8a** | Extract Component + new (**done on `refactor/p8-header-row`**, with the header menu's project switch of P10; not yet: the menu's `Open in new window` and `Split right` (W4), pins past the first in a `…` menu (they clip for now)) | `PaneHeader`: mark and name with the project menu, pins, `コマンド`, sidebar buttons (no shortcuts slot); `TabStrip` keeps tabs and `+`; narrow-pane order per spec. The `human-first-ui` review on screenshots decides whether the tools' folder needs a quiet mark (never a control) | preview: one, two, three panes, a narrow pane, a No project pane | R10 |
| **P8b** | spec: other-project tabs (**done with P8a**: `tab-project-mark.tsx`) | `TabItem` shows the tab's project mark when it is not the pane's | preview | — |
| **P8c** | spec: `+` and pins (**done on `refactor/p8c-keyboard-follows-pane`**: the `+` and pins since P6c/P8a; `terminal.new`, the keyboard's new browser tab and the split commands follow the focused pane (`app/pane-projects.ts` `focusedPaneToolsFolder`, `paneToolsFolder`); `R12-pane-tools-read-pane-project` 5 → 2; with the last two TP1 files (`TabGroupPane`, `workspace-tab-model`) on `placeOfThread`, TP1 → 0) | `new-tab-items` leaves open in this pane for the pane's project at the tools' folder; a shell of another host is a tab of this pane; pins render in the header | `new-tab-pins.test.ts`, new leaf tests, preview (a WSL terminal in a storefront pane keeps the header); also `terminal-commands`, `use-tab-keyboard` and `pane-split-commands` act on the focused pane and its tools' folder (spec: keyboard) | `R12-pane-tools-read-pane-project` −3 |
| **P8d** | spec: pane sidebars (the sidebar has shown the tools' folder since P6c and its toggle sits in the header since P8a; left: the panel buttons beside the toggle) | `PaneSidebar` shows the tools' folder; sidebar keys migrated | `pane-sidebars.test.ts`, preview | — |
| **P9** | Remove Dead Code (contract) (**done on `refactor/p9-remove-front-tab-rule`**: `lib/pane-context.ts` deleted, `R12-no-front-tab-context` 8 → 0 and `error`, `R1-no-injected-callbacks` 9 → 8; left: `workspace-tab-model`'s read of `activeWorkspaceId`, which writes the window's front workspace for its 27 readers — it goes when that role is replaced, see the plan's open points) | delete the sets (`resolvePaneContext`, `paneTabSet`, `workspaceSet`, `startTabSet[Of]`, `NO_PROJECT_SET`), `usePaneSet`, `setTabSetResolver` (closing picks the pane's most recent tab), and the `paneWorkspaces` copy (the sidebar's open-project marks become a selector over the stored panes); `workspace-tab-model` stops writing `activeWorkspaceId` from the front tab | tests, arch:check | `R12-no-front-tab-context` → 0 (the migration file keeps its exception until the old key is removed); `R12-pane-tools-read-pane-project` → 0; `R1-no-injected-callbacks` 8 |
| **P10** | spec: header menu, New thread tab (the header menu's swap is done with P8a; **one New thread tab per pane done on `refactor/p10-new-thread-per-pane`**: `stores/start-tab-store.ts` keeps each tab's place (`start:<uuid>`), `app/start-tabs.ts` opens the focused pane's (`openStartTab`, `startTabOf`) and moves the old single tab once (`moveOldStartTab`, old entries removed); each tab has its own draft; session-store's `startTab`, `openStartTab`, `showQuickStart` and the sidebar's `startProject` went) | the header's project menu swaps tabs through project memory; one New thread tab per pane | tests, preview | — |
| **W2** | spec: open in new window (desktop checks D1–D3) (**done on `refactor/w2-title-bar-everywhere`**: a pop-out opens without the OS title bar on Windows (`openAppWindow(…, pane)`) and draws `TitleBar.tsx` without the main window's sidebar toggle, settings and update button; checked in the browser preview's `?window=workspace` view, the Tauri window itself not yet) | every pane window draws `TitleBar.tsx`; `title_bar::install` for every window the factory makes | a Tauri build (the browser preview has no windows): the person or a Tauri preview | — |
| **W3a** | Replace Callback with Parameter (`scripts/codemods/explicit-layout-key.ts`) (**done on `refactor/w3a-explicit-layout-key`**) | the tab layout store's actions take a layout key, which callers find with `layoutKeyOf` (`lib/layout-key.ts`, from session-store's `inWindowTabs`); the callback slot `setTabScopeResolver` and `tabScope` go. No behaviour change: `layoutKeyOf` of a layout key is that key | both baselines unchanged | `R1-no-injected-callbacks` 8 → 7 |
| **W3b** | Parallel Change (with W4) (desktop check D9) (**done on `refactor/w4-pane-windows`** for pane windows: each keeps its layout under its id (`WINDOW_ID`, `pane-<uuid>`), the open ones are listed in `stores/pane-windows-store.ts` and the main window reopens them at start; not yet: the old pop-out layouts and session-store's `paneTree`/`columns`, which go with the `workspace` pop-outs in W5) | layouts keyed by window id (`WINDOW_ID` from the URL), pop-out layouts migrated; session-store's `paneTree`/`columns` (P2) go with the workspace pop-outs they serve | migration tests, tests | `R1-no-injected-callbacks` 7 |
| **W4** | spec: open in new window (desktop checks D4–D8, D10, D11) (**done on `refactor/w4-pane-windows`**: the `pane` role (`WorkspaceWindow`'s `PaneWindow`: Zomfy's title bar over the same `WorkspaceTabs` and panes); a tab, a thread row, a project card and the header menu's `Open in new window` open one (`lib/pane-window.ts`, `paneWindowSeed`); a tab is held by one window (`lib/window-holds.ts`) and a thread picked elsewhere brings its window forward; a new tab no window holds goes to the focused window, else the main one; closing a window returns its tabs (`returnWindowTabs`), and an emptied window closes. Not yet: dropping a tab or a pane's header onto another window (D6: released outside, it opens a new window), dragging a pane's header out, the header menu's `Split right`, the sidebar workspace menu's `Open in new window` (still the old pop-out until W5), and pruning split terminal panes in a pane window: all done in W4b) | `WorkspaceWindow` becomes a pane window (the same `SplitLayout` and panes); drag-out sources per the spec; a thread's tab in one window; closing a window returns its tabs | `new-window-target.test.ts` extended, Tauri check | — |
| **W4b** | spec: open in new window, the rest of W4 (desktop checks D6, D12) (**done on `refactor/w4b-pane-window-drops`**: a tab released over another Zomfy window lands in the pane under the pointer, or a new split at its edge, and leaves the window it came from in one save (`takeTabFrom`; `components/tab-layout/window-drop.ts` places it, `lib/pane-window.ts` finds the window and sends `PANE_DROP_EVENT`); a pane's header dragged by its empty space becomes a split there (`insertPane`), or released elsewhere a window of its own; the header menu's `Split right` (a new pane of the project, with its remembered tabs); the sidebar workspace menu's `Open in New Window` opens a pane window; split terminal panes are pruned in a pane window too. The pure tab-group operations moved to `stores/layout-groups.ts` first, so the store stays within its budget) | the parts of W4 the spec asks for that W4 left | `new-window-target.test.ts` extended, Tauri check | — |
| **W5** | Remove Dead Code (contract) (**done on `refactor/w5-drop-workspace-popouts`**: the `workspace` window role with `WINDOW_WORKSPACE_ID` and `WINDOW_SESSION_ID`, the pop-out window's root, its return event and `popOutWorkspace`, session-store's `poppedOut`, `onPoppedOutSelect`, the old pane tree (`paneTree`, `columns`, `lib/pane-tree.ts`, `components/pane-drop.ts`) and the window's front workspace `activeWorkspaceId`; `focusedPaneSidebarKey` answers a pane window's own. The panes baseline loses step 13, the old pop-out, so steps 14 and 15 keep the docs folder's terminal and page in the app pane, where step 13 had taken them out) | `WINDOW_WORKSPACE_ID`, `?window=workspace`, `poppedOut` and `inWindowTabs`'s popped-out branch | tests, arch:check | `R12-windows-not-fixed-to-a-folder` → 0 |
| **W6** | spec: the floating panel (**done on `refactor/w6-floating-pane`**: `layoutSplits` (only a window's project panes split) stops every split in the floating panel: drop zones, `Move Tab to Split`, the split commands; a floating layout saved with splits becomes one pane (`onePane`); its header row shows its folder's project with no menu and is the panel's title bar for moving and maximizing) | the floating panel becomes one project pane (header row, tabs, `+`), not split | tests, preview | — |
| **C1** | Remove Dead Code (no backward-compatibility fallbacks, decided by the person 2026-12-06) (**done on `refactor/drop-compat-fallbacks`**: `zomfy.tab-layout.v1` moves to v2 once and its key is removed (it was read whenever v2 was missing and left in place); the carry-over of open chats from the storage before chats opened one by one (`hidden`, `carryOverOpenChats`, `wasShownBefore`), the seeding of the window layout from the old front workspace (`seedWindowLayout`) and the hand-over of a window's single right sidebar to its focused pane went; the crash recovery clears `zomfy.tab-layout.v2`, not v1) | nothing keeps old behaviour or old names alive for older versions; a one-time migration of stored state removes the old key in the same step | tests, both baselines unchanged | — |
| **V1** | Rename (ts-morph codemod) (**V1a done on `refactor/v1-pane-names`**: the meaning-2 rows of `scripts/codemods/workspace-rename-table.json`, by `scripts/codemods/pane-names.ts` (32 identifiers, `activeSessionByWorkspace` → `frontTabByKey` among them) and `move-module.ts` (14 files: `PaneArea.tsx`, `PaneWindow.tsx`, `MainArea.tsx`, `FloatingPane.tsx`, `floating-pane/`, `project-panels.tsx`, `tab-model.ts`, `lib/windows.ts`); stored names moved once with the old ones removed (`zomfy.layout.v1`'s `frontTabByKey`, settings revision 4, the two `zomfy.floating-pane.*` keys); the floating panel's UI strings say panel. The ratchet follows a relative dynamic-import specifier of a moved module as it did an `@/` one. **V1b done on `refactor/v1b-layout-key`** by `scripts/codemods/pane-layout-keys.ts`, function by function: the tab layout store's actions, the tab model's layout functions (`useTabs`, `syncFrontTab`, `selectLayoutTab`, `activateTab`, `closeTabs`), the tab group commands (V1a's leftover `layoutWorkspaceId` among them) and the props of `PaneArea`, `TabGroupPane`, `TabItem`, `TabContextMenu`, `SplitLayout` and `useTabKeyboard` take a `layoutKey`; a value used as a folder as well (`openBrowserTab`, `duplicateBrowserTab`, a closed tab's own `workspaceId`, the drawer's, sidebar's and panels' folders) stays the folder record's. The pane strings say pane (decided by the person 2026-12-06). **V1c done on `refactor/pane-names-last`** after the folder record's R3, by `scripts/codemods/pane-names-last.ts`: a dragged tab's and the keyboard's tab context's `workspaceId` are `layoutKey`, layoutKeyOf's parameter `keyOrFolder`, the DOM attributes `data-pane-area` and `data-main-area`; six Japanese entries no code used are gone; TP3 is 0 and `error`) | pane-side names: `WorkspaceTabs` → `PaneArea`, `WorkspaceTab` → `Tab`, `WorkspaceLayout` → `WindowLayout`, `workspace-tab-model.ts` → `tab-model.ts`, `workspace-panels.tsx` → `project-panels.tsx`, `WorkspaceWindow` → `PaneWindow`, `FloatingWorkspace` → `FloatingPane`, `workspace-window.ts` → `windows.ts`; pane and window UI strings that say workspace reworded | typecheck, tests, replay suite byte-identical | — |
| **A1** | Map (research), no code (**done on `refactor/a1-front-workspace-map`**: [the map](../as-is/panes-and-windows.md#the-windows-front-workspace-plan-leaf-a1): of the 26 files, 12 read what is on screen, 10 where something new goes (`workspace-navigation` both), 4 the window's bookkeeping, as do session-store's 43 reads) | the window's front workspace (`activeWorkspaceId`): each of its readers (27 files at P9) classified by what it means there: the thread or tab on screen (the status bar's branch, notifications, the usage meter), the focused pane's project or tools' folder (dialogs' defaults, commands, palettes), or layout bookkeeping inside session-store and `workspace-tab-model` (its writer); a table in the [as-is map](../as-is/panes-and-windows.md) with the replacement for each group | the table covers every reader (`grep -rnw activeWorkspaceId`), each with one meaning | — |
| **A2** | Introduce selectors (Branch by Abstraction 1) (**done on `refactor/a2-front-workspace-selectors`**: `lib/front-tab.ts` `frontTab` / `useFrontTab` (what is on screen) and `placeForNew` / `usePlaceForNew` (where something new goes), pure rules in `lib/front-tab-of.ts` with `tests/front-tab-of.test.ts`; nothing reads them yet) | one reader per meaning, still answered from `activeWorkspaceId`: the thread on screen (the focused pane's front tab), the focused pane's tools' folder (`focusedPaneToolsFolder`, P8c), and whatever A1 finds for the bookkeeping | unit tests; both baselines unchanged | — |
| **A3** | Replace Query (codemod where mechanical), one commit per group (**done on `refactor/a3-front-workspace-readers`**: groups S and F, no corner differed; left: the four bookkeeping readers, for W3b, W4 and A4) | each group of readers moves to its selector; a reader whose answer would change in a corner (no tab in front, the floating panel) is listed and left for A4, Mikado-style | both baselines unchanged; preview of the status bar, the sidebar's rows and the dialogs | — |
| **A4** | Remove Dead Code (contract) (**done on `refactor/a4-front-from-pane`**: `frontTab` answers from the window's own front tab (its focused pane's, kept under its layout key: `WINDOW_TABS` or a pane window's id) and the folder that tab is in; `placeForNew` from the focused pane's tools' folder; the readers that read them inside a store selector use `useFrontTab`, `useFrontTabId` or `usePlaceForNew`; the main and pane windows no longer write `activeWorkspaceId`, `workspace-tab-model` no longer reads it, and `sidebarWorkspaceId` with its last-workspace memory went (the project panes' sidebars show their tools' folder). The baselines record `frontTab` and `placeForNew` instead: the folder in front is the same at every step; `placeForNew` differs where A1 said (another project's tab in front, a quick thread, the New thread tab). Left for W5: the field itself, which the old `workspace` pop-outs and their `paneTree`/`columns` still use) | the selectors stop reading `activeWorkspaceId`; `workspace-tab-model` stops writing it; the field leaves session-store | tests; the replay baseline changes only where A1 said | `R12-pane-tools-read-pane-project` → 0, then `error` |

# Checks only the desktop build can show

No isolated desktop instance can run beside the person's app (a dev build and a second build share
`~/.zomfy` and replace the daemon on port 7801), so these are checked by the person in the release that
carries this goal; anything else is checked in a browser preview and the tests before merging. Fixes
follow at once if one fails.

| # | Leaf | Check in the desktop app |
|---|---|---|
| D1 | W2 | A pop-out window (a workspace's `Open in New Window`) has Zomfy's title bar and no Windows title bar: `Zomfy` at the left, ＿ □ ✕ at the right, no sidebar toggle, settings or update button. |
| D2 | W2 | In that window, ＿ minimises, □ maximises and restores (and the icon changes), ✕ closes it; dragging the bar moves the window and a double-click on it maximises. |
| D3 | W2 | The agent dashboard's own window keeps the Windows title bar. |
| D4 | W4 | A tab dragged out of the main window opens a new window where it was dropped, the tab in a pane of its project with a header row; the tab leaves its old pane. The same from the tab menu's `Open in New Window`. |
| D5 | W4 | In a pop-out window: split right, `+` → a terminal of another host, drag in a tab of another project: it works as the main window's panes do (header, other-project mark, the pane keeps its project). |
| D6 | W4 | A tab dragged from one window onto another drops into the pane (or a new split at its edge) where it was released; a pane's header dragged onto another window becomes a split there. |
| D7 | W4 | Opening from the main window's sidebar a thread whose tab is in a pop-out window brings that window forward with the tab in front; the thread's tab is in one window only. |
| D8 | W4 | Closing a pop-out window puts its tabs back into the main window: each pane's tabs into a pane of the same project, else a new split on the right. |
| D9 | W3b | Quitting and restarting Zomfy brings each pop-out window back with its panes and tabs. |
| D10 | W4 | A tab nobody has placed yet (a terminal opened from a pop-out's `+`, a thread an agent starts) lands in the window the person is using (the focused one), else in the main window (decided 2026-12-06). |
| D11 | P8c, W4 | In a pop-out window, `` Ctrl+Shift+` `` opens a terminal in that window's focused pane's tools' folder. |
| D12 | W4b | A pane's header dragged out by its empty space opens the pane in a window of its own where it was released; the header menu's `Split right` opens a new pane of the same project on the right. |

# Order

| Wave | Leaves | Can run side by side |
|---|---|---|
| 1 | P0, W1 | yes (different files) |
| 2 | P3 (done), P4, the R12 exception | yes |
| 3 | P1a's editor-tabs group (done) | — |
| 4 | P6a, P6b | yes |
| 5 | P6c + P7 (one release), with P1a's other groups | no |
| 6 | P8a, P8b, P8c, P8d | P8b with P8c; P8a and P8d both touch `TabGroupPane` and go one after the other |
| 7 | P9; W2, W3a; then P1b | P9 alone; W2 with W3a; P1b after W3b |
| 8 | W3b with W4, then W5 | no |
| 9 | P10, W6 | yes |
| 10 | V1, after thread-place's rename codemod (renames last, [vocabulary](../../decisions/refactor-vocabulary.md)) | no: one codemod across many files at a time |
| beside 7–9 | A1, A2, then A3 (its groups one after another), then A4 | A1 and A2 beside the W leaves; A3 and A4 touch session-store and go alone |

At most two workers at once (memory), one preview at a time.

# What this plan needs from thread-place

| Id | Needed | By | Until it lands |
|---|---|---|---|
| I1 | `ProjectRef`: how a project is named in the window (a catalog project, or No project), owned by the projects context | P6a | P6a waits; whichever lane needs it first adds it in a commit of its own (shared contract, AGENTS.md) |
| I2 | `projectOfThread(thread)` in `features/threads` | P7, P8b | the selector derives it from the thread's folder, as today; switches when the thread record states its project |
| I3 | The `Workspace` → `Worktree`/`Folder` rename codemod merged | V1 | V1 waits; P-leaves keep the old names |

What thread-place needs from this one: nothing reads a thread's host or folder in the pane code except
through the threads feature (their rule); the tab's own folder (`tabWorkspaceId`) stays for the tab and
the drawer and moves under that rule when they add it.

# Not covered here

- The window's front workspace (`activeWorkspaceId`) is covered by leaves A1–A4.

- The amended glossary row and the "layout" box in [design](../to-be/design.md) still say workspace;
  they change with V1 (or with thread-place's rename, whichever comes first).
- The dashboard window.
- Moving threads between hosts.

[^decision]: Decision: projects open as panes
[^design]: Zomfy's target structure, sections 4-5
[^as-is]: Panes and windows (as-is)

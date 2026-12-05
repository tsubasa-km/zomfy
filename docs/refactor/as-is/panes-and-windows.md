---
type: Research
title: "Panes and windows (as-is): how a split area finds its workspace"
description: "Map of the desktop's split areas, tabs, right sidebars, + menu and pins, pop-out windows and the floating panel at development 7228b398: where a pane's workspace is worked out from its front tab (resolvePaneContext and the sets), how layouts are stored, how windows are made, and every file that reads the pane's or the window's workspace, with counts."
status: stable
tags: [refactoring, desktop, panes, tabs, windows, as-is]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes" }
  - { id: spec-panes, resource: "/specs/panes-as-workspaces.md", title: "Spec: a split pane shows one workspace's tabs at a time" }
  - { id: design, resource: "/refactor/to-be/design.md", title: "Zomfy's target structure, sections 4-5" }
  - { id: code, resource: "https://github.com/tsubasa-km/zomfy/tree/7228b398/apps/desktop", title: "apps/desktop at development 7228b398" }
---

The panes side of the [projects open as panes](../../decisions/projects-open-as-panes.md) decision,
mapped on `development` at `7228b398` before any change. It covers points 2–6 of the decision: what a
split area acts on, its header and tabs, its right sidebar, the `+` menu and pins, and the windows.
The data side (a thread's project and host, the Workspace → Worktree/Folder rename) is mapped in
`docs/refactor/plan/thread-place.md` by the other lane.

All counts come from the commands under [How it was measured](#how-it-was-measured), run in
`apps/desktop/src`.[^code]

# The pieces

```mermaid
flowchart TB
  subgraph Main["Main window (WINDOW_ROLE = main)"]
    WT["WorkspaceTabs.tsx<br/>SplitLayout of the 'window' layout"]
    TGP["TabGroupPane.tsx (one per leaf)"]
    PC["PaneContext.tsx<br/>usePaneSet: set, context, shown tabs"]
    LPC["lib/pane-context.ts<br/>resolvePaneContext, workspaceSet,<br/>startTabSet, paneTabSet, nextFrontTab"]
    TS["TabStrip.tsx: tabs, +, pins,<br/>QuickCommandsButton, sidebar toggle"]
    NTM["NewTabMenu.tsx + new-tab-items.tsx<br/>(the + quick pick)"]
    PIN["PinnedTabButtons.tsx<br/>newTabPins (window setting)"]
    PS["PaneSidebar.tsx<br/>pane-sidebar-store"]
    DR["ToolDrawer.tsx (front tab's terminals)"]
    WT --> TGP --> PC --> LPC
    TGP --> TS --> NTM & PIN
    TGP --> PS & DR
  end
  subgraph Pop["Pop-out window (WINDOW_ROLE = workspace)"]
    WW["WorkspaceWindow.tsx<br/>one workspace: WINDOW_WORKSPACE_ID"]
  end
  FL["FloatingWorkspace.tsx<br/>one workspace: floatingWorkspaceId"]
  TL[("tab-layout-store<br/>zomfy.tab-layout.v1<br/>layouts by scope")]
  SS[("session-store<br/>activeWorkspaceId, startTab,<br/>poppedOut, paneTree (zomfy.layout.v1)")]
  TGP --> TL
  WW --> TL
  FL --> TL
  PC --> SS
  LPC -. "setTabSetResolver (callback slot)" .- TL
  SS -. "setTabScopeResolver (callback slot)" .- TL
```

## A pane's workspace is worked out, not stored

- `TabGroup` in `stores/tab-layout-store.ts` holds `id`, `tabOrder`, `activeTabId` and
  `recentTabIds`, nothing about a project or a folder.[^code]
- `usePaneSet` (`components/tab-layout/PaneContext.tsx`) gives every tab a **set**: its workspace's id,
  `NO_PROJECT_SET` for a quick thread's, the New thread tab the set of where it starts
  (`startTabSetOf` in session-store), a browser tab none. `resolvePaneContext` picks the front tab's
  set, else the pane's last set (a module-level `Map`, memory only), else its most recent tab's.[^spec-panes]
- The pane shows only its set's tabs (`paneTabSet`); the other sets stay in `tabOrder`, hidden. Closing
  a tab picks the next one of the same set (`nextFrontTab`, through the `setTabSetResolver` slot that
  `app/thread-navigation.ts` fills).
- The set a pane shows is **copied** into a second module store, `paneWorkspaces`, by an effect
  (`usePublishPaneWorkspace`), so the left sidebar can mark which projects are open
  (`useOpenPaneWorkspaces`, read by `ChatList.tsx`). This is derived state kept in sync by an effect,
  which the [state decision](../../decisions/refactor-client-state.md) rules out.
- In a pop-out window or the floating panel the layout's key is that workspace's id, and every pane's
  context is that workspace.

## What reads "the workspace" instead of the pane

The pane passes its `context` down to its strip, `+` menu, pins and sidebar as a string prop
(`workspaceId`, `context`). Several tools of the pane skip that prop and read a **window-level**
"current workspace" instead:

| Reader | Reads | Used for |
|---|---|---|
| `components/tab-layout/terminal-commands.tsx` | `focusedWorkspaceId()` (lib/workspace-navigation: the floating panel's while focused, else `activeWorkspaceId`) | `terminal.new` and shell commands |
| `components/tab-layout/use-tab-keyboard.tsx` | `activeWorkspaceId` | tab switching keys |
| `components/tab-layout/pane-split-commands.ts` | `activeWorkspaceId` | split commands |
| `components/tab-layout/workspace-tab-model.ts` | `activeWorkspaceId`, `inWindowTabs` | which tabs the window lists |
| `components/tab-layout/TabGroupPane.tsx` | `sidebarWorkspaceId` (for an empty pane) | the empty pane's project |
| `components/right-sidebar/session-panel/UsageLimitsSegment.tsx` | `activeWorkspaceId` | usage of the shown thread |
| `keybindings/app-commands.ts` | `focusedWorkspaceId()` | app shortcuts |
| `session-store.ts` | `sidebarWorkspaceId`, `paneSidebarWorkspaceId`, `focusedPaneSidebarKey` | the New thread tab's place, the focused pane's sidebar |

`activeWorkspaceId` is written whenever a tab comes to the front, so every one of these follows the
front tab of the focused pane, which is how a terminal of another host turns the whole pane into that
host's folder (problem 1 of the decision).[^decision]

## Three split models

| Model | Where | State | Status |
|---|---|---|---|
| Tab layout (split tree of tab groups) | `stores/tab-layout-store.ts`, `components/tab-layout/SplitLayout.tsx` | `layouts[scope]` = `{ root, groups, focusedGroupId }`; scope is `'window'` or a workspace id | live, the main window, pop-outs and the floating panel |
| Workspace pane tree | `session-store.ts` `paneTree`, `columns` (`zomfy.layout.v1`), `lib/pane-tree.ts` | which workspaces were shown side by side | from before tabs became window-wide; `paneTree` has 15 references, all inside session-store |
| Floating panel | `FloatingWorkspace.tsx`, session-store `floating` | one workspace, open/maximised | live, keyed by `floatingWorkspaceId` |

The [to-be design](../to-be/design.md) gives all of it to one owner, `features/layout/model`, with
"one split tree".[^design]

## Storage

| Key | Owner | Holds | Keyed by |
|---|---|---|---|
| `zomfy.tab-layout.v1` | tab-layout-store | `layouts`, tab `meta`, `open` chats | layout scope (`'window'` or a workspace id), then group id |
| `zomfy.pane-sidebars.v1` | pane-sidebar-store | open, panel, width per pane | `paneSidebarKey(scope, groupId)` |
| `zomfy.layout.v1` | session-store | `activeWorkspaceId`, `paneTree`, `columns`, … | — |
| `newTabPins` in settings | settings-store | pinned `+` leaves, in order | one list for the window |

A popped-out window and the main window share `zomfy.tab-layout.v1` and reload it on the `storage`
event.

## Windows

| Window | Made by | Content | Title bar |
|---|---|---|---|
| Main | Tauri config | `App.tsx`, the window layout | Zomfy's own (`TitleBar.tsx`); `title_bar::install` turns off decorations for `main` only |
| Pop-out (one per workspace) | `popOutWorkspace` in `lib/workspace-window.ts`: `new WebviewWindow('workspace-…', { url: ?window=workspace&workspace=<id> })` | `WorkspaceWindow.tsx`: that workspace's layout, no split across workspaces, "Back to the main window" | the system's (decorations on) |
| Dashboard | `popOutDashboard` in `lib/dashboard-window.ts` | the agent dashboard | the system's |

`WINDOW_ROLE`, `WINDOW_WORKSPACE_ID` and `WINDOW_SESSION_ID` (lib/window-role.ts) come from the URL.
While a workspace is popped out it leaves the main window (`poppedOut`, `inWindowTabs`).

# Measurements

## Files that read the pane's or the window's workspace

48 files, 188 references to `activeWorkspaceId`, `sidebarWorkspaceId`, `paneSidebarWorkspaceId`,
`focusedPaneSidebarKey`, `focusedWorkspaceId`, `usePaneSet`, `usePaneContext`, `useOpenPaneWorkspaces`,
`startTabSetOf`, `inWindowTabs`, `WINDOW_WORKSPACE_ID`, `floatingWorkspaceId`, `resolvePaneContext` or
`tabWorkspaceId`. The top of the list:

| Refs | File | Mostly |
|---|---|---|
| 66 | `session-store.ts` | `activeWorkspaceId` ×43 |
| 12 | `components/tab-layout/PaneContext.tsx` | the set machinery |
| 8 | `lib/workspace-navigation.ts` | `activeWorkspaceId`, `floatingWorkspaceId` |
| 8 | `components/tab-layout/workspace-tab-model.ts` | `inWindowTabs` ×4 |
| 6 | `components/tab-layout/TabGroupPane.tsx` | `usePaneSet`, `sidebarWorkspaceId` |
| 5 | `components/WorkspaceWindow.tsx` | `WINDOW_WORKSPACE_ID` ×4 |
| 5 | `components/CommandPalette.tsx` | `activeWorkspaceId`, `floatingWorkspaceId` |
| 5 | `app/thread-navigation.ts` | `inWindowTabs`, `startTabSetOf` |
| 4 each | `keybindings/app-commands.ts`, `status-bar/status-bar-segments.tsx`, `sidebar/SessionRow.tsx`, `sidebar/ChatList.tsx` | |

The other 36 files have 1–3 references each; 27 files read `activeWorkspaceId` (63 references).

## The set machinery

| Symbol | Call sites outside `lib/pane-context.ts` |
|---|---|
| `resolvePaneContext` | 2 |
| `workspaceSet` | 4 |
| `startTabSet` | 3 |
| `paneTabSet` | 2 |
| `nextFrontTab` | 2 |
| `NO_PROJECT_SET` | 7 |
| `contextOfSet` | 2 |

8 files use it: `app/thread-navigation.ts`, `components/WorkspaceTabs.tsx`, `components/sidebar/ChatList.tsx`,
`components/tab-layout/PaneContext.tsx`, `components/tab-layout/TabGroupPane.tsx`, `lib/pane-context.ts`,
`session-store.ts`, `stores/tab-layout-store.ts`. Two of the nine approved R1 callback slots,
`setTabScopeResolver` and `setTabSetResolver`, exist for it ([rules](../rules.md)).

## Naive try

Deleting `lib/pane-context.ts`, `PaneContext.tsx` and `WINDOW_WORKSPACE_ID` (reverted at once) gives 8
type errors in 6 files: `session-store.ts` 2, `ChatList.tsx` 2, `tab-layout-store.ts`, `TabGroupPane.tsx`,
`WorkspaceWindow.tsx`, `WorkspaceTabs.tsx` 1 each. These are missing-module errors that stop the checker
from going deeper; the readers table above is the fuller measure of what follows.

## Tests that pin today's behaviour

`tests/panes-as-workspaces.test.ts`, `pane-sidebars.test.ts`, `pane-tree.test.ts`, `new-tab-pins.test.ts`
and `new-window-target.test.ts` in `apps/desktop`. The replay baseline (`tests/baseline/desktop-replay.scenario.ts`)
covers threads and runs, not panes.

# How it was measured

```bash
cd apps/desktop/src
P='\b(activeWorkspaceId|sidebarWorkspaceId|paneSidebarWorkspaceId|focusedPaneSidebarKey|focusedWorkspaceId|usePaneSet|usePaneContext|useOpenPaneWorkspaces|startTabSetOf|inWindowTabs|WINDOW_WORKSPACE_ID|floatingWorkspaceId|resolvePaneContext|tabWorkspaceId)\b'
grep -rlE "$P" --include=*.ts --include=*.tsx . | while read f; do echo "$(grep -oE "$P" "$f" | wc -l) $f"; done | sort -rn
for s in resolvePaneContext workspaceSet startTabSet paneTabSet nextFrontTab NO_PROJECT_SET contextOfSet; do
  printf '%s ' "$s"; grep -rnw "$s" --include=*.ts --include=*.tsx . | grep -v lib/pane-context.ts | wc -l; done
```

Not measured: how often each path runs, and which of the 27 `activeWorkspaceId` readers mean "the
focused pane" and which mean "the thread on screen"; the plan sorts them one by one.

[^code]: apps/desktop at development 7228b398
[^spec-panes]: Spec: a split pane shows one workspace's tabs at a time
[^decision]: Decision: projects open as panes
[^design]: Zomfy's target structure, sections 4-5

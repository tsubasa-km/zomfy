---
type: Spec
title: One right sidebar per project pane
description: Each project pane of every window has its own right sidebar showing the pane's project at the tools' folder (the folder of the project's thread last in front), not whatever tab is in front; its buttons sit at the right end of the pane's header row.
status: stable
x-zomfy-implementation: in-progress
tags: [ui, tabs, sidebar, panes]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T12:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes" }
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: project panes" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
---

# Problem

Each split pane has had its own right sidebar since the first version of this spec, but what it shows
is the workspace of the pane's front tab (`sidebarWorkspaceId`, `paneSidebarWorkspaceId`), so clicking a
tab of another project or host turns the sidebar to that folder.[^as-is] With
[project panes](project-panes.md) the sidebar belongs to the pane's project.[^decision]

# What it does

- **A sidebar per pane.** Every leaf of every window's split tree has its own right sidebar at its own
  right edge, beside its tabs and body, under the right end of its header row. Pop-out windows
  included.
- **What it shows.** The pane's project at **the tools' folder**
  ([project panes](project-panes.md#the-tools-folder)): the folder of the pane's project's thread in
  front, else of the one last in front, else the project's main checkout on the last used host. Files,
  changes, checks, ports and the other panels of that folder. A billing-api thread or a WSL terminal in
  front of a storefront pane leaves the sidebar where it was, on storefront.[^panes]
- **No project.** A No project pane has no sidebar and its header row has no sidebar buttons, as a
  pane with context none has today.
- **Its own state.** Open or closed, the panel shown and the width are kept per pane
  (`stores/pane-sidebar-store.ts`, keyed by the window and the pane), across restarts. A pane made by a
  split starts closed; a pane that goes away takes its state with it. Opening another project in a pane
  keeps its sidebar's state.
- **The buttons.** The toggle and the panel buttons sit at the **right end of the pane's header row**,
  moved up from the tab strip; the tab strip keeps only the tabs and the `+`. In a narrow pane the
  header's other items give way first ([project panes](project-panes.md)).
- **Shortcuts and commands.** `sidebar.right.toggle`, the panel shortcuts (`sidebar.explorer.toggle`
  and the rest) and the places that open a panel (`setRightSidebar`: the status bar, a card's checks
  badge, the explorer's search) act on the focused pane of the focused window. A press inside a
  pane's sidebar focuses that pane.
- **Width.** Dragging a sidebar's edge sets that pane's width; a double-click resets it. A sidebar is
  never wider than half its pane.
- **Dropping a tab on a pane** is unchanged: a split divides the whole pane, its sidebar included; the
  sidebar counts as the pane's right side ([splitting panes](splitting-panes.md)); a target inside the sidebar that takes the drop itself
  (the side chat's composer, the file tree) wins.

# Changes from today

| | Today | With project panes |
|---|---|---|
| What it shows | the front tab's workspace (the New thread tab: where it starts) | the pane's project at the tools' folder: follows only threads of the pane's project |
| Its buttons | the trailing end of the tab strip | the right end of the header row |
| Pop-out window | the window's one workspace | each pane its own, as in the main window |
| Floating panel | no sidebar | one project pane; no sidebar, as today |
| Storage key | layout scope (`'window'` or a workspace id) and group id | window and pane; migrated once |

# Performance

Each pane reads its own sidebar entry and its own tools' folder; switching to a tab that is not a
thread of the pane's project redraws no sidebar.

# Acceptance

- Two panes, storefront and billing-api: each sidebar shows its project; bringing a billing-api tab to
  the front of the storefront pane leaves its sidebar on storefront; bringing a storefront thread in a
  worktree to the front turns it to that worktree.
- The sidebar buttons are at the right end of the header row; the tab strip has none.
- The shortcut toggles the focused pane's sidebar only, in the main window and in a pop-out window.
- A No project pane has no sidebar and no sidebar buttons.
- Sidebar state saved before the change is there after the first start.
- `bun run typecheck` and `bun test` in `apps/desktop` pass; a preview shows one, two and three panes
  with sidebars open.

[^decision]: Decision: projects open as panes
[^panes]: Spec: project panes
[^as-is]: Panes and windows (as-is)

---
type: Spec
title: Every window has project panes; drag a tab, a thread, a project or a pane out to open it in a new one
description: "A pop-out window is the same as the main window: split project panes with header rows, its own saved layout, Zomfy's own title bar, tabs that move between windows; a tab, a thread row, a project card or a pane's header released outside the window opens a new window there."
status: stable
x-zomfy-implementation: done
tags: [desktop, windows, drag-and-drop, tabs, sidebar, panes]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T12:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes" }
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: project panes" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
---

# Problem

A pop-out window shows one workspace (one folder): it cannot be split, it has no other projects'
tabs, and it draws the system's title bar while the main window draws Zomfy's.[^as-is] The decision
makes every window the same.[^decision]

# What it does

## Every window is the same

- A window other than the main one (code: a **pane window**) shows a split tree of
  [project panes](project-panes.md), each with its header row, tabs, `+` and right sidebar, as the main
  window does. It can be split, panes can be dragged within it, and tabs move between windows.[^panes]
- It draws **Zomfy's own title bar** (`TitleBar.tsx`, the window controls in the page) on Windows, as
  the main window does; the left sidebar and the status bar are the main window's only.
- Its layout (split tree, panes, their projects and tabs) is **saved by window**, so reopening Zomfy
  brings each window back where it was, with its panes.
- "Back to the main window" goes away: a tab or pane goes back by dragging it onto the main window.

## Opening a window

Released outside every Zomfy window, or picked from a menu, these open a new window near the pointer:

| Dragged out (or menu) | The new window has one pane of | In front |
|---|---|---|
| A tab (strip or drawer); tab menu `Open in New Window` | the tab's project | the tab, which leaves its old pane |
| A thread row of the left sidebar; its menu `Open in new window` | the thread's project | the thread (a side chat: the chat it came from) |
| A project card | the project, with its remembered tabs ([project panes](project-panes.md#a-project-remembers-its-tabs)) | its last front tab, else its latest thread |
| A pane's header row; the project menu's `Open in new window` | the pane's project, with all the pane's tabs | the pane's front tab; the pane leaves its window |
| A tab of the [floating panel](project-panes.md) | nothing opens: its menu has no `Open in New Window`, and released outside the window it stays where it was (decided by the person 2026-12-15: the tab stayed in the panel too, so it showed in two places and broke a tab's one window) | — |

A thread's tab lives in one window at a time: if it is already open in a window, that window comes
forward with it in front instead.

## Moving between windows

- **A new tab no window holds yet** (a terminal opened from a `+`, a thread an agent starts, a chat
  opened from a notification) goes to the window the person is using, the focused one; with no Zomfy
  window focused, to the main window (decided by the person 2026-12-06).
- Dragging a tab onto another window drops it there as in its own window (into a pane, or into a new
  split at the edge).
- Dragging a pane's header onto another window puts the pane there as a new split.
- **Closing a window closes its tabs**, as a browser does: each tab as if the person closed it in its
  pane (a file with unsaved changes asks first, and Cancel keeps the window open), and nothing moves
  to the main window. A thread stays in the sidebar and can be opened again (decided by the person
  2026-12-09; until then the tabs moved to the main window, which they did not want). A window with no
  tabs left closes by itself.

The dashboard window is not a pane window and stays as it is. The browser preview has no windows; there
nothing happens.

# Changes from today

| | Today | With project panes |
|---|---|---|
| A pop-out shows | one workspace (`WINDOW_WORKSPACE_ID`) | panes of any projects |
| Split | no | yes |
| Title bar | the system's | Zomfy's |
| Its tabs in the main window | removed while it is open (`poppedOut`) | a tab is in one window; nothing else is removed |
| Layout key | the workspace id | the window |
| Going back | "Back to the main window", or drag the header | drag a tab or a pane's header (closing the window closes its tabs) |

# Acceptance

- A chat tab dragged out of the window opens a window there with that chat, in a pane of its project
  with a header row.
- In that window: split right, open a terminal of another host from `+`, drag a tab of another project
  in; the window looks and works as the main window's panes do, and its title bar is Zomfy's.
- Restarting Zomfy brings the window back with its panes.
- Closing the window closes its tabs: the main window's panes are unchanged, the window's threads stay
  in the sidebar, and an unsaved file asks before the window closes.
- Unit tests (`tests/new-window-target.test.ts`, extended) cover what each source opens and that a closing
  window's tabs go nowhere; a preview (Tauri) shows a split pop-out window with Zomfy's title bar.

[^decision]: Decision: projects open as panes
[^panes]: Spec: project panes
[^as-is]: Panes and windows (as-is)

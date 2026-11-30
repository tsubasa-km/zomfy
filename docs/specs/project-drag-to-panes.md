---
type: Spec
title: Drag a project onto a split area to open it there
description: A project card dragged from the left sidebar onto a pane's edge splits the pane and shows the project's tab set in the new pane (its most recent thread, or the New thread screen with the project picked); dropped on a pane's centre, that pane switches to the project.
status: stable
x-zomfy-implementation: in-progress
tags: [desktop, sidebar, panes, drag-and-drop]
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T06:00:00Z" }
---

# Problem

A thread row dragged from the left sidebar onto a pane opens as a tab there, or in a new split from
the pane's edge ([panes-as-workspaces.md](panes-as-workspaces.md)). A project card cannot be
dragged: to put a project beside the one on screen, the person splits a pane, then finds one of the
project's threads in the sidebar and clicks it, while it is the project they had in mind.

# What it does

The project card's header (badge and name, [threads-under-projects.md](threads-under-projects.md))
is a drag source on the sidebar's drag channel (`sidebar-drag.ts`, `kind: 'project'`), the channel
thread rows use. A plain click still folds and unfolds the card: the drag starts only past the
activation distance. The No project card is not a source.

Dropped on a pane of the window, the project goes where a thread row would, with the same zones and
the same hint (`resolveTabDropTarget`, `tab-drop-geometry.ts`), so what the hint shows is what the
drop does:

| Dropped on | Result |
|---|---|
| A pane's edge band (left, right, top, bottom of its body) | A new split on that side shows the project |
| A pane's centre | That pane shows the project |
| The pane's tab row | The project's tab is placed there in the row |

"Shows the project" means the pane comes to the project's tab set: the project's most recent live
thread (top-level, not archived, not a side chat, on any host the project is set up on, by last
activity) comes to the front of that pane, which then works in that thread's workspace. A project
with no thread gets the New thread screen there, with the project picked (`setStartProject`); the
host is chosen on that screen as usual ([projects-across-hosts.md](projects-across-hosts.md)).

Dropped elsewhere in the main area, the project opens as before (`WorkspaceMain`: its main
checkout). A pop-out window or the floating panel takes no project drop.

# Acceptance checks

- Dragging a project card to a pane's right band shows the right-half hint and, on release, a new
  right split showing the project's latest thread.
- Dragging it to a pane's centre shows the whole-pane hint and switches that pane to the project.
- A project with no threads opens the New thread screen in the new split, the project picked.
- Clicking a project header still folds it.
- Unit tests cover which thread a project opens.

# Out of scope

- Dragging the No project card, or a project between windows.
- Reordering project cards by drag.

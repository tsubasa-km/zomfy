---
type: Spec
title: Drag a project onto a split area to open it there
description: "A project card dragged from the left sidebar onto a pane switches that pane to the project, as choosing it in the pane's header menu does; dropped on a pane's edge, a new split opens the project the same way."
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

Dropped on a pane of the window, the project **opens in that pane** ([project panes](project-panes.md)),
with the zones and hint every drag onto a pane has ([splitting panes](splitting-panes.md)), so what the hint
shows is what the drop does (changed at the person's request on 2026-12-07; before, the drop opened one of
the project's threads as a tab):

| Dropped on | Result | Hint |
|---|---|---|
| A pane's middle, or its tab row | That pane switches to the project | the whole pane |
| The ring around the middle | A new split on that side opens the project, in half the pane | that half |
| The pane's outer edge | A new pane of the row (or column) opens the project, all of them the same size | the whole row's new shares |

"Switches to the project" is exactly what choosing the project in the pane's header menu does
([project panes](project-panes.md#the-header-row)): all the pane's tabs, whatever project they are
from, go into the old project's memory and leave the pane, and the dropped project's remembered set comes in
(its last front tab in front). With nothing remembered, the pane is empty; its `+` and New thread start in
the project. A new split from an edge opens the project the same way: its remembered tabs, or
empty; the focus moves to it ([project panes](project-panes.md#the-model)).

- Dropped on a pane that already opens the project, nothing changes.
- The project the pane opens is the card's own (its host); the project's other hosts stay its copies.
- A pane window has no sidebar, so a project card reaches no pane there: released outside the main
  window, the card opens a window of its own ([open in new window](open-in-new-window.md)), as before.
- Dropped elsewhere in the main area, the project opens as before (`MainArea`: its main checkout). The
  floating panel takes no project drop.

# Acceptance checks

- Dragging a project card to the right of a pane's middle shows the right-half hint and, on release, a new right
  split opening the project, with the tabs it remembers, and the focus moves to the new pane.
- Dragging it to a pane's centre or tab row shows the whole-pane hint; on release the pane's header shows
  the project, all its old tabs are gone into the old project's memory and the dropped project's are back.
- Dropping a pane's own project changes nothing.
- Clicking a project header still folds it.
- Unit tests cover the switch, the split and the pane's own project.

# Out of scope

- Dragging the No project card, or a project between windows.
- Reordering project cards by drag.

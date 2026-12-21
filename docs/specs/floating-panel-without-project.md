---
type: Spec
title: "The floating panel has no project"
description: "The floating panel stops being a project pane: no project mark or name in its header, no project-only pins, commands, panels or workflows, and nothing it opens lands in a project; it is this computer's scratch place for threads and shells, in the floating folder, over any screen."
status: draft
x-zomfy-implementation: planned
tags: [desktop, floating-panel, panes, projects]
generated: { by: "claude-code/opus-5.5", at: "2026-12-21T00:00:00Z" }
sources:
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: a split area opens a project (its floating panel section)" }
  - { id: pins, resource: "/specs/new-tab-menu-and-pins.md", title: "Spec: the + quick pick and pins" }
  - { id: sidebars, resource: "/specs/pane-sidebars.md", title: "Spec: one right sidebar per project pane" }
  - { id: windows, resource: "/specs/open-in-new-window.md", title: "Spec: every window has project panes" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
---

# Goal

In the person's words (2026-12-21):

> I want the floating workspace to have no concept of a project.

The floating workspace is the **floating panel** in the UI (フローティングパネル) and in
[project panes](project-panes.md#the-floating-panel). This spec takes the project out of it and changes
nothing else about it (its toggle, its window controls, how it moves, resizes and minimizes).

# Today (from the code at v0.2.93)

The floating panel shows the tabs of one folder: the local daemon's **floating folder** (`floating`,
`project-registry.ts`), whose path is the folder set by `_harness/floating/cwd/set` (no UI calls it), else
the home folder. Its `projectId` is null and stays null even when its path is a project's (threads there
are No project, `thread-project.ts`). Only this computer's floating folder is used; other hosts' are left
out (`host-lists.ts`). Its tab layout is keyed by that folder and holds only that folder's tabs
(`window-holds.ts`); tabs neither drag in nor out, and a project card or sidebar thread cannot be dropped
on it.

Yet it is drawn and wired as a **project pane** of No project ([project panes](project-panes.md#the-floating-panel)):

| Where | What it shows or does about a project |
|---|---|
| Header, slot 1 (`PaneHeader.tsx`, `PaneProjectMenu`) | The dashed No-project mark and `No project` (プロジェクトなし), as the project slot of every pane; no menu opens from it in the floating panel (the branch for a layout that holds no project panes), but it sits where every other pane's project menu is |
| Pins (`PinnedTabButtons`) | The window's pins; those that need a project (a project's quick command, a workflow, a project panel) show greyed, as in any No-project pane |
| `コマンド` (`QuickCommandsButton`) | Global commands only (the folder has no project); its save action reads "Save a quick command for this folder" |
| `+` › New thread, the agent button (`FloatingPaneWindowControls`) | A thread starts at once in the floating folder (no New thread tab), local host, No project |
| `+` › Terminal (`new-tab-terminal.tsx`) | This computer's shells open in the floating folder. **Another host's shells open in that host's first project's main checkout** (`defaultTerminalFolder`), so the tab belongs to that project's folder and lands in the **main window**, not in the panel |
| `+` › `Other folder…` | The New terminal dialog lists projects' folders; the terminal opens in the picked folder, so it too lands in the main window |
| `+` › Agent › workflows (`useWorkflowItems`) | None: the folder has no project |
| `+` › Panel (`project-panels.tsx`) | Every panel, among them **Project** (`panel:project`), Workflows, Source Control and Checks, on the floating folder |
| Right sidebar | None (`sidebars={false}`, [pane sidebars](pane-sidebars.md)) |
| Drawer | The floating folder's terminals and panels, as in any pane |
| Left sidebar, counts | Floating threads are left out of the cards and counts: "that panel's" |
| Manager | The Manager chat lives in the floating folder (`open-manager.ts`) |

# The change

## What the floating panel is for

**This computer's scratch place**: quick threads and shells that belong to no project, at hand over any
screen without changing the panes under it. It is not a pane and not a project's workplace. It has no
project, and nothing in it names, picks or needs one.

## Its header

The header row stays the panel's title bar (drag to move, double-click to maximize). Left to right:

| Slot | What |
|---|---|
| 1 | The pins that work here (below) |
| 2 | `コマンド`: the global quick commands |
| — | Empty space (the drag area) |
| end | The window controls: the agent button, maximize/restore, minimize |

There is **no project slot**: no mark, no name, no `No project`. Seen at a glance, the floating panel is
told apart by its place (it floats above the panes, with its shadow) and its window controls, not by a word.

## What it offers

- **New thread** and the agent button: a thread in the floating folder on this computer, as today.
- **Shells**: this computer's shells only, in the floating folder. Other hosts are not offered (see open
  question 2); `Other folder…` is not offered (a terminal in another folder is that folder's, and belongs
  in the main window).
- **Quick commands**: the global ones; saving one from here saves a global command.
- **Pins**: only pins that work here show (a shell of this computer, an agent, the browser, a folder
  panel). Pins that need a project or another host are **left out**, not greyed: a greyed pin says "this
  needs a project", which is the concept being removed.
- **Panels**: those about a folder or a thread, on the floating folder as today (Explorer, Search, Source
  Control, Checks, Problems, Ports, Session, Side chat, plugin panels). **Project** and **Workflows** are
  not offered.
- **Workflows**: none, as today.
- **Drawer**: the floating folder's terminals and folder panels, as today.

## Where things run

Everything started in the floating panel runs **in the floating folder on this computer** (the folder set
for it, else the home folder), as **No project**, and its tab is the panel's. Nothing started there lands
in the main window or in a project.

## Existing floating tabs

No floating tab belongs to a project today: the panel holds only tabs of the floating folder, whose
project is always null. Nothing needs moving. A terminal in the panel that `cd`s into a project's folder
is still the panel's. A floating thread the person moves into a project (`move_chat`) leaves the panel,
as today, and opens under that project in the main window.

## What does not change

- The toggle (floating button or status bar), its unread mark, the shortcuts, maximize, minimize, size
  and place.
- The panel's tabs stay out of the left sidebar; they cannot be dragged out to a window or a pane.
- The Manager chat stays in the floating folder.
- [Project panes](project-panes.md) keep No project for main-window panes: a pane of the main window may
  still open No project. Only the floating panel stops being a project pane.

# Open questions

Each with a recommendation; the person's answers replace them.

1. **What the floating panel is for.** *Recommendation*: this computer's scratch place for project-less
   threads and shells, as written above.
2. **Shells of other hosts (WSL, SSH)**: today they open in a project's folder there and land in the main
   window. Options: (a) not offered in the floating panel; (b) offered, in that host's home folder, as
   tabs of the panel (needs the panel to hold other hosts' floating folders, which share the id
   `floating`, a protocol change). *Recommendation*: (a) now; (b) only if the person asks for it.
3. **Pins that need a project or another host**: greyed (today) or left out? *Recommendation*: left out
   in the floating panel only; main-window panes keep greying them.
4. **Choosing the floating folder** (`_harness/floating/cwd/set` exists, no UI uses it). *Recommendation*:
   out of scope; the home folder stays the default.
5. **Should `No project` also leave main-window panes** (a pane of the main window that opens no
   project)? *Recommendation*: no; the person asked about the floating panel only.
6. **Threads started in the floating panel in the left sidebar**: still left out? *Recommendation*: yes,
   as today: they are the panel's, and its toggle carries their unread mark.

# Acceptance

- The floating panel's header shows no project mark or name; its pins, `コマンド`, empty drag area and
  window controls are in that order; dragging the empty area moves the panel.
- Its `+` offers New thread, this computer's shells, the browser and the folder panels; no `Other
  folder…`, no other host, no Project or Workflows panel; no greyed project pins in its header.
- A thread and a shell started from the panel run in the floating folder on this computer and stay in
  the panel; the main window's panes do not change.
- Main-window panes look and act as before (No project panes included).
- `bun run typecheck`, the desktop tests and `bun run arch:check` pass; a preview shows the panel's header
  in light and dark, wide and narrow.

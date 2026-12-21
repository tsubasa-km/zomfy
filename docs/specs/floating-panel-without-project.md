---
type: Spec
title: "The floating panel has no project"
description: "The floating panel stops being a project pane: no project mark or name in its header, no project-only pins, commands, panels or workflows, and nothing it opens lands in a project; it is a scratch place for threads and shells over any screen, on this computer or any connected host (WSL, SSH), each run in that host's floating folder, whose id becomes `floating-<hostId>` so hosts no longer collide."
status: draft
x-zomfy-implementation: planned
tags: [desktop, daemon, protocol, floating-panel, panes, projects, hosts]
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

**A scratch place**: quick threads and shells that belong to no project, on this computer or any
connected host (WSL, SSH), at hand over any screen without changing the panes under it. It is not a pane
and not a project's workplace. It has no project, and nothing in it names, picks or needs one.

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

- **New thread** and the agent button: a thread in this computer's floating folder, as today.
- **Agents and shells of every connected host**, each in **that host's floating folder**
  ([other hosts](#other-hosts)). `Other folder…` is not offered (a terminal in another folder is that
  folder's, and belongs in the main window).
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

Everything started in the floating panel runs **in the floating folder of the host it was started on**
(this computer unless another host was picked), as **No project**, and its tab is the panel's. Nothing
started there lands in the main window or in a project.

## Other hosts

Decided by the person on 2026-12-21 (against the first draft's recommendation to offer this computer
only): the floating panel lets them use other hosts too, WSL and SSH.

### Where a thread or shell runs there

In **that host's floating folder**: every daemon already has one (`project-registry.ts`), its path the
folder set for it on that host (`_harness/floating/cwd/set`), else that host's home folder, else the
daemon's own fallback folder when home is not usable. So "the floating folder" means the same on every
host, and a WSL shell opens in the WSL home, an SSH shell in the remote home. It is No project there too:
the daemon never gives the floating folder a project.

### Floating folder ids stop colliding

Today every daemon names its floating folder `floating`, while the desktop finds a folder by its id alone
(`allFolders().find((w) => w.id === …)`), so it leaves every other host's floating folder out
(`host-lists.ts`) and uses only this computer's.

The change: **each daemon names its floating folder after its host id**, `floating-<hostId>`, the id it
keeps in `host.json` ([one host id](shared-host-identity.md)). Folder ids then stay unique across hosts as
every other folder id (random) already is.

- **Protocol**: `HarnessState.floatingFolderId` keeps its name and meaning; only its value changes. The
  desktop and the phone already read it from each host's state and never spell `floating`; the
  `Folder.projectId` comment ("null for the floating workspace") stays true.
- **Daemon**: `FLOATING_FOLDER_ID` becomes a value of the host (`floatingFolderIdOf(hostId)`); its readers
  (`agent-conversations.ts`, the `"floating"` literal in `session-move.ts`, `project-registry.ts`) use it.
- **Saved data, once**: the daemon rewrites saved thread records whose folder is `floating` to the new id
  the first time it starts with this change (terminals are live processes, not saved, so they start in
  the new id); the desktop moves its saved floating-panel layout and front tab, which are keyed by the old
  id, to the panel's own key (below). No alias of the old id and no path for a daemon that still says
  `floating` stays: the change ships to every host's daemon in one release.
- **Desktop**: `hostedFolders` stops leaving other hosts' floating folders out; a folder is a floating
  folder when its id is its host's `floatingFolderId`. The left sidebar, its counts and the command
  palette leave out **every** host's floating threads, not only this computer's.
- **The panel's layout** gets a key of its own (not a folder id): it holds the tabs of every host's
  floating folder, and only those. `inWindowTabs`, `windowHolds` and `layoutKeyOf` ask "is this any
  host's floating folder" instead of comparing with this computer's.

### The `+` menu

The quick pick offers hosts the way a main-window pane's `+` already does for shells
([new tab menu](new-tab-menu-and-pins.md)): connected hosts only, this computer first.

| Row | With one connected host | With several |
|---|---|---|
| `New thread` (first row) and the header's agent button | This computer | This computer |
| `Agent` › … | That host's agents | One branch per host (its machine icon and name), each listing that host's available agents |
| `Terminal` › … | That host's shells | One branch per host, as today; every shell opens in that host's floating folder (no longer in a project's checkout) |
| `SSH connections…` | As today | As today: once connected, its host appears in the branches |

A pinned shell keeps its host as today; a pinned agent (`chat:<agent>`) starts on this computer.

### Tabs of other hosts

A tab of another host shows a **small mark of its host** (the machine icon the sidebar's rows use: penguin
for WSL or Linux, server for others) before its own icon, only while the panel holds tabs of more than one
host; its tooltip starts with the host's name. Tabs of this computer show none.

### While that host is disconnected

- Its threads and shells keep running on that host, as any thread does when the desktop loses the link.
- Their tabs **stay in the panel, in their place**, and behave as a main-window tab of a disconnected host
  does today: a chat's composer shows it is reconnecting and sends nothing; a shell's tab keeps its last
  screen. On reconnect they are live again and their transcripts replay as after any reconnect.
- The `+` and pins do not offer that host until it is back.
- A host removed in Settings takes its tabs with it.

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
2. ~~Shells of other hosts (WSL, SSH)~~ **Decided by the person on 2026-12-21**: other hosts are offered
   (the first draft recommended this computer only). Designed in [other hosts](#other-hosts).
3. **Pins that need a project or another host**: greyed (today) or left out? *Recommendation*: left out
   in the floating panel only; main-window panes keep greying them.
4. **Choosing the floating folder** (`_harness/floating/cwd/set` exists, no UI uses it). *Recommendation*:
   out of scope; the home folder stays the default.
5. **Should `No project` also leave main-window panes** (a pane of the main window that opens no
   project)? *Recommendation*: no; the person asked about the floating panel only.
6. **Threads started in the floating panel in the left sidebar**: still left out? *Recommendation*: yes,
   as today: they are the panel's, and its toggle carries their unread mark (now of every host's).

New questions from the decision on other hosts:

7. **Which folder on another host**: its floating folder (its home unless set otherwise) or always its
   home? *Recommendation*: its floating folder, as written: one rule for every host, and today it is the
   home folder anyway.
8. **The floating folder's new id**: `floating-<hostId>` (the daemon's id from `host.json`), or keep
   `floating` and make the desktop find folders by host and id everywhere? *Recommendation*:
   `floating-<hostId>`: one value changes in the protocol and one migration on the daemon, against a
   change to every folder lookup in the desktop.
9. **`New thread` and the header's agent button with several hosts**: always this computer, or the host
   of the tab in front? *Recommendation*: always this computer; another host is picked from `+` › Agent,
   so the button never changes meaning with the tab in front.
10. **Host marks on tabs**: only while the panel holds tabs of more than one host, or always on tabs of
    other hosts? *Recommendation*: only while it holds more than one, the rule the sidebar's rows follow.
11. **A tab of a disconnected host**: as a main-window tab today (no mark on the tab itself), or dimmed?
    *Recommendation*: as today; the same question for main-window tabs belongs to its own change.
12. **The Manager on other hosts**: stays on this computer only? *Recommendation*: yes; nothing here asks
    for more.

# Acceptance

- The floating panel's header shows no project mark or name; its pins, `コマンド`, empty drag area and
  window controls are in that order; dragging the empty area moves the panel.
- Its `+` offers New thread, the agents and shells of every connected host (a branch per host when there
  are several, this computer first), the browser and the folder panels; no `Other folder…`, no Project or
  Workflows panel; no greyed project pins in its header.
- A thread and a shell started from the panel on this computer, on WSL and on an SSH host each run in that
  host's floating folder (its home by default), are No project, and stay in the panel with their host's
  mark; the main window's panes and left sidebar do not change.
- Each host reports its floating folder as `floating-<hostId>`; threads saved in `floating` before the
  change are in the new folder after the first start, and the panel shows the same tabs as before.
- With the WSL host disconnected, its tabs stay in place and its shells are not offered; on reconnect the
  tabs are live again.
- Main-window panes look and act as before (No project panes included).
- `bun run typecheck`, the desktop tests and `bun run arch:check` pass; a preview shows the panel's header
  in light and dark, wide and narrow.

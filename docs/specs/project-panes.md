---
type: Spec
title: "A split area opens a project: its header row, +, pins, commands and sidebar act on that project"
description: "Every split area of every window is a project pane: it opens one project (or No project), stored with the window's layout; a header row above the tabs shows the project's mark and name with a menu to open another, its pins, its commands and the right sidebar's buttons; its tools act on the folder of the project's thread last in front; its tabs may come from any project, marked with their project; opening a thread from the sidebar finds or makes a pane of its project; a pane is its project's workplace, so changing its project swaps all its tabs, and each project remembers its set; saved layouts are migrated."
status: stable
x-zomfy-implementation: in-progress
tags: [desktop, panes, tabs, projects, sidebar, windows]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T12:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes, with its follow-up decisions" }
  - { id: vocabulary, resource: "/decisions/refactor-vocabulary.md", title: "Decision: one word per thing (amended)" }
  - { id: today, resource: "/specs/panes-as-workspaces.md", title: "Spec today: a split pane shows one workspace's tabs at a time" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
---

# Problem

A split area has no identity of its own today. What it acts on is worked out from the tab in front
([today's spec](panes-as-workspaces.md)), so opening a terminal of another host from its `+` switches
the whole area to that host's folder, and a pop-out window is one folder that cannot be split.[^as-is]
The person wants one place per project where that project's tools are, with any tab allowed in it.[^decision]

This spec replaces [panes-as-workspaces](panes-as-workspaces.md) once built. The `+` quick pick's tree,
search and keyboard stay as written there; the pins move to the header row
([new-tab-menu-and-pins](new-tab-menu-and-pins.md)). Agreed by the person on 2026-12-05 with the
decision's follow-up decisions.

# Words

- **Project pane** (UI: **pane**, ペイン, where the split area itself is named, its header showing its
  project; code: `pane`): a leaf of a window's split tree (decided by the person 2026-12-06).
- **Project**: a catalog project ([projects across hosts](projects-across-hosts.md)) or **No project**.
  A project has a folder on each host it is set up on: its main checkout, its worktrees.
- **The tools' folder** of a pane: the folder (on its host) that the pane's `+`, `コマンド` and right
  sidebar act on (below).
- "Workspace" is not said in the UI any more.[^vocabulary]

# The model

```mermaid
flowchart LR
  W[Window] --> L[Split tree]
  L --> P1[Pane: storefront]
  L --> P2[Pane: billing-api]
  P1 --> H1[Header row: storefront's tools]
  P1 --> T1["Tabs: storefront's, plus BA Retry webhooks"]
  P2 --> H2[Header row: billing-api's tools]
  M[(Project memory)] -. "last tabs per project" .- P1 & P2
```

- A pane **opens one project, or No project**. That is the pane's own state, saved with the window's
  layout. It never changes because a tab comes to the front, is dragged in or closed.
- A pane is its project's **workplace** (the person, 2026-12-07): every tab in it, whatever project the tab is
  from, and its New thread tab, belong to that workplace. When the pane's project changes, **all its tabs
  swap**: the whole set goes into the old project's memory, the new project's remembered set comes in, and
  nothing of the old one stays. The old set comes back when its project is opened again.
- It changes only when the person asks: the header's project menu, opening a thread from the
  sidebar (below), dropping a project card on the pane, or a split made from a project. A project card
  dropped on a pane's middle switches the pane as the header menu does; on its edge, a new split opens the
  project ([project drag to panes](project-drag-to-panes.md), 2026-12-07).
- A pane holds tabs of **any** project. The tabs of its own project show as today. A tab of another
  project shows that project's mark (below); nothing about the pane changes because of it.
- A split that makes a new pane **moves the focus to it** (decided by the person 2026-12-07): a project
  dropped on a pane's edge, `Split right`, a tab, thread or file split off, a pane or tab dropped in from
  another window. The new pane is the marked one, empty or not, and the keyboard acts on it.
- How a new pane shares the space is in [splitting panes](splitting-panes.md).
- Every pane shows **all** its tabs. Nothing is hidden by project any more: the "sets" of today's
  spec go away.

# The tools' folder

What the `+`, `コマンド` and the right sidebar act on:[^decision]

- When the tab in front is a **thread of the pane's project**, the folder of that thread (its main
  checkout or worktree, on its host).
- With **any other tab** in front (a terminal, a file, a browser tab, a thread of another project),
  the folder they had before: the folder of the pane's project's thread that was last in front.
- A **new pane**, or one whose project has had no thread in front yet, starts at the project's **main
  checkout on the last used host**.
- No project: the host's default folder.

It is worked out from the pane's own tabs and their order of last use, which the layout already keeps;
nothing new is stored for it. Only the tools' target follows the tab in front: the pane's project and
its tabs never do. No control sets it. Whether the header shows it at all is settled by the
`human-first-ui` review of the header row (plan leaf P8a): if the folder needs showing, it is a quiet
mark (a host icon and branch name, muted), never a control.

# The header row

A row above the tab strip, the full width of the pane (its sidebar included, so the sidebar's
buttons sit above the sidebar). Left to right:

| Slot | What | Look |
|---|---|---|
| 1 | The project's **mark and name**, one button | The mark as the left sidebar draws it (its colour and initials); the name in the pane's strongest text; a small chevron. No project: a dashed, empty mark and `No project`. |
| 2 | **Pins** | Icon buttons, each the leaf's own icon (a shell's mark, an agent's icon); agent entries add a short label. Tooltips give the full name. |
| 3 | **Commands** | `QuickCommandsButton` as today: a play icon and `コマンド` (the word stays: the icon alone is not universal). |
| end | **Right sidebar buttons** | The sidebar toggle and the panel buttons, moved up from the tab strip, at the right end. A pop-out window's "Back to the main window" goes away (see [open-in-new-window](open-in-new-window.md)). |

The tab strip below keeps only the **tabs and the `+`**. There is no shortcuts slot.

How it is meant to be seen (human-first): the eye lands on the mark and the name, the one strong
element, so the person knows which project this area is at a glance; the tools sit after it in the
same places in every pane, so they are found by position, not read; the sidebar buttons stay at the
right edge where the sidebar opens. There are no headings, no helper sentences and no state words.

- **The focused pane** is marked on the header row as the strip marks it today (its background one
  step lighter); nothing else moves.
- **Narrow panes**: what gives way, in order: `コマンド`'s word (icon stays, tooltip keeps the word),
  then pins beyond the first into a `…` menu. The mark, the name (truncated) and the sidebar buttons
  always stay.
- **The project menu** (slot 1): a filterable list of projects (mark, name), `No project` first, the
  pane's project checked. Picking one opens it in this pane: all the pane's tabs swap
  ([the model](#the-model)). With nothing remembered, the pane is empty. It also has `Open in new window` and `Split right` for the pane's project. A pane `Split right`
  makes with nothing to bring back stays empty, across restarts, until it is closed; a pane emptied by
  moving or closing its last tab closes.
- **Dragging the header** out of the window opens the pane in a window of its own; onto another pane
  splits there ([open-in-new-window](open-in-new-window.md)).

# Tabs of other projects

- A tab whose thread, terminal, file or panel belongs to another project than the pane's shows that
  project's **mark** (small, its colour and initials) at the start of the tab, before its own icon.
  A tab of No project in a project pane shows the dashed mark. Tabs of the pane's own project and
  browser tabs show no mark.
- Its tooltip starts with the project's name.
- Such a tab keeps its own host and folder: a terminal of WSL in a storefront pane is still a WSL
  terminal; a thread of billing-api still runs in billing-api's folder.
- The header, `+`, pins, commands and sidebar stay the pane's project whatever tab is in front. The
  **drawer** still holds the front tab's terminals.

# What the pane's project does

- **`+` and pins** run for the pane's project at the tools' folder: `New thread` opens the pane's New
  thread tab starting there; a shell opens a terminal tab **in this pane** in the project's folder on
  the picked host (the tools' folder's host first, then the other hosts the project is set up on); a
  host the project is not set up on offers to set it up there
  ([projects across hosts](projects-across-hosts.md)). The new tab is a tab of the pane's project.
- **No project pane**: `New thread` starts a quick thread; a shell opens in the host's default folder;
  pins that need a project show greyed, as a pin whose target is missing does.
- **Right sidebar**: the tools' folder ([pane-sidebars](pane-sidebars.md)).
- **Commands**: the project's quick commands, then the global ones, run in the tools' folder.
- **Keyboard**: `terminal.new` and the other pane commands act on the focused pane and its tools'
  folder.

# Opening a thread from the sidebar

(Also from the Inbox, search, a notification, the dashboard.)

1. If the thread's tab is open in this window, that tab comes to the front (its pane is focused).
2. Else, if a pane of the thread's project is open in this window, the thread opens there as a tab
   (the preview-tab rule of the sidebar still holds).
3. Else **the focused pane opens the thread's project** as its header menu does (its header
   changes and all its tabs swap, [the model](#the-model)), with the thread in front, added to the
   remembered set when it is not in it.

A thread some other project's remembered set holds leaves that set when it is opened.

A thread's tab lives in one window at a time: if it is open in another window, that window comes
forward with the tab in front.

# A project remembers its tabs

- Each project keeps the **whole tab set** of the last pane that left it: every tab, whatever project it is
  from, and the New thread tab, in order, and the one in front.
- Opening the project in a pane (a switch, a new pane, a new window) brings that set back, the tab last in
  front in front. Proposed change (draft, 2026-12-21): the project's threads open as tabs too, the most
  recent or the thread that opened the project in front
  ([opening a project opens its threads](project-opens-its-threads.md)). A remembered tab is in no pane until then, or until the person opens that tab itself, which
  takes it out of the memory.
- The same project may be open in two panes, each with its own tabs. When both leave it, the one that left
  last comes first in the set, then the other's tabs: no tab is lost.
- The memory is kept with the window layouts, across restarts. A tab whose thread, terminal or file
  is gone is dropped from it.

# The New thread tab

Each pane may have one New thread tab, part of its project's tab set, so each project's set has its own. It
starts in the pane's project at the tools' folder. Picking
another project on it turns it into a tab of that project (it then shows that project's mark) and
leaves the pane as it is.

- `New thread` (the sidebar's button, `Ctrl+N`, a pane's `+`, an empty pane) brings the focused pane's
  New thread tab to the front, making one when the pane has none. Started from a folder or a project
  (a sidebar project's `+`, a project card dropped on a pane), it starts there.
- Each New thread tab keeps its own draft and where it starts, so two panes can each have one half
  written.
- **Its agent** (decided by the person 2026-12-21): every New thread starts on the Settings default agent
  (Settings › Agents › Default agent). An agent picked in its composer, or by `New {agent} Thread`, lasts
  for that tab only and is not remembered for the next New thread; opening `New thread` again without an
  agent goes back to the default. An agent the host cannot run gives way to the default, then Claude. The
  composer's other picks (model, effort, permission mode, Codex's Fast) are still remembered for the next
  New thread, as their specs say. A pane window's panes have them too; the floating panel has none.
- The one New thread tab older versions kept moves, once, into the pane that held it; its old entries
  are removed.

# The floating panel

Proposed change (draft, 2026-12-21): the floating panel stops being a project pane and has no project at
all ([the floating panel has no project](floating-panel-without-project.md)). Until it is agreed and built,
this section holds.

The floating panel is one project pane: header row, tabs, `+`, pins; it does not split.

- Its tabs are its own folder's (the floating folder), so its header shows that folder's project (No project
  for a scratch folder) with no project menu, and its tools act on that folder.
- Its header row is also the panel's title bar: dragged by its empty space it moves the panel, and a
  double-click maximizes it.
- Its edges take a dropped tab into the pane as its body does; there is no split zone and no `Move Tab to
  Split`. A layout saved while it could split becomes one pane, its tabs in reading order.

# Every window

A pop-out window has the same panes, header rows and split tree as the main window
([open-in-new-window](open-in-new-window.md)). Each window saves its own layout. A new tab no window holds
yet goes to the focused window, else the main window (decided 2026-12-06).

# Migration of saved layouts

Once, when the new layout format is first read (`zomfy.tab-layout.v1` → v2):

- **The main window**: each pane takes the project of the tab it showed in front, by today's rules
  (the front tab's set; for a browser tab, the pane's most recently shown tab that had a set); a
  quick thread or the no-project set gives No project; nothing gives No project.
- The pane **keeps the tabs of that project** (today's shown set) and its browser tabs. The tabs it was
  hiding (other sets) move into their projects' memory, so the screen looks as it did and nothing is
  lost; if two panes hid tabs of the same project, the focused pane's are remembered, then the others'
  in reading order (a v1 layout keeps no time across panes).
- **A pop-out window's layout** (keyed by its workspace id) is not carried over: the old pop-out windows
  are gone (plan leaf W5) and their tabs show in the main window. **The floating panel's** becomes its one
  pane's.
- **Right sidebars** (`zomfy.pane-sidebars.v1`) keep the state already kept per pane; the older single
  sidebar of a window is not carried over.
- **Pins** (`newTabPins`) are unchanged.
- The same migration removes the old key: no version reads it afterwards, and nothing keeps old
  behaviour or old names alive for older versions (decided by the person 2026-12-06).

# What it does not do

- No moving threads between hosts ([decision](../decisions/projects-open-as-panes.md), "Not decided
  here").
- No control to pick the tools' folder; no shortcuts slot.
- No sorting of tabs by project and no warning about tabs of other projects.
- The dashboard window stays as it is.

# Acceptance

Built by the [project panes plan](../refactor/plan/project-panes.md) (done 2026-12-07). What only the
desktop build shows (title bar, real windows, drags between windows, a window closing; the plan's checks
D1–D12) is checked by the person after the release that carries it.

- Two panes, storefront and billing-api: each header shows its project; `+` → a WSL shell in the
  storefront pane opens a WSL terminal tab there and the header still shows storefront.
- A storefront pane with a thread in a worktree in front: the sidebar and `+` act on that worktree;
  bringing a terminal or a billing-api tab to the front leaves them there.
- Dragging a billing-api tab into the storefront pane: the tab shows billing-api's mark; the header,
  `+` and sidebar stay storefront.
- Opening a thread from the sidebar: its open tab comes forward; else it opens in a pane of its
  project; else the focused pane's header changes to its project, its old tabs are gone, and
  the project's remembered tabs are back with the thread in front.
- The header menu: picking billing-api in a storefront pane takes every tab out (into
  storefront's memory, other projects' tabs and the New thread tab too) and brings billing-api's set back;
  picking storefront again brings the whole old set back, the same tab in front.
- Closing storefront's last pane and opening storefront again brings its tabs back.
- A saved layout from before shows the same tabs in each pane after the first start, each pane's
  header showing the project it had in front.
- A pop-out window can be split and each of its panes has a header row.
- `bun run typecheck`, the desktop tests (the migration, the tools' folder and the open-a-thread rules
  have unit tests) and `bun run arch:check` pass; a preview shows the header row in one, two and three
  panes and in a narrow pane.

[^decision]: Decision: projects open as panes, with its follow-up decisions
[^vocabulary]: Decision: one word per thing (amended)
[^as-is]: Panes and windows (as-is)

---
type: Spec
title: "A split area opens a project: its header row, +, pins, commands and sidebar act on that project"
description: "Every split area of every window is a project pane: it opens one project (or No project), stored with the window's layout; a header row above the tabs shows the project's mark and name with a menu to open another, its pins, its commands and the right sidebar's buttons; its tabs may come from any project, marked with their project; opening a thread from the sidebar finds or makes a pane of its project; each project remembers its last pane's tabs; saved layouts are migrated."
status: draft
x-zomfy-implementation: planned
tags: [desktop, panes, tabs, projects, sidebar, windows]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes" }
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
([new-tab-menu-and-pins](new-tab-menu-and-pins.md)).

# Words

- **Project pane** (UI: the project; code: `pane`): a leaf of a window's split tree.
- **Project**: a catalog project ([projects across hosts](projects-across-hosts.md)) or **No project**.
  A project has a folder on each host it is set up on: its main checkout, its worktrees.
- **Place** of a pane: the host and folder of its project that its tools use (see
  [Open questions](#open-questions), Q1).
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
- It changes only when the person asks: the header's project menu, opening a thread from the
  sidebar (below), dropping a project card on the pane, or a split made from a project.
- A pane holds tabs of **any** project. The tabs of its own project show as today. A tab of another
  project shows that project's mark (below); nothing about the pane changes because of it.
- Every pane shows **all** its tabs. Nothing is hidden by project any more: the "sets" of today's
  spec go away.

# The header row

A row above the tab strip, the full width of the pane (its sidebar included, so the sidebar's
buttons sit above the sidebar). Left to right:

| Slot | What | Look |
|---|---|---|
| 1 | The project's **mark and name**, one button | The mark as the left sidebar draws it (its colour and initials); the name in the pane's strongest text; a small chevron. No project: a dashed, empty mark and `No project`. |
| 2 | The project's **place** (Q1) | A quiet chip: the host's machine icon and the branch or folder name; only when the project is on more than one host or the pane is on a worktree. |
| 3 | **Pins** | Icon buttons, each the leaf's own icon (a shell's mark, an agent's icon); agent entries add a short label. Tooltips give the full name. |
| 4 | **Commands** | `QuickCommandsButton` as today: a play icon and `コマンド` (the word stays: the icon alone is not universal). |
| 5 | **Shortcuts** | See Q2; nothing is drawn until it is decided. |
| end | **Right sidebar buttons** | The sidebar toggle and the panel buttons, moved up from the tab strip, at the right end. A pop-out window's "Back to the main window" goes away (see [open-in-new-window](open-in-new-window.md)). |

The tab strip below keeps only the **tabs and the `+`**.

How it is meant to be seen (human-first): the eye lands on the mark and the name, the one strong
element, so the person knows which project this area is at a glance; the tools sit after it in the
same places in every pane, so they are found by position, not read; the sidebar buttons stay at the
right edge where the sidebar opens. There are no headings, no helper sentences and no state words.

- **The focused pane** is marked on the header row as the strip marks it today (its background one
  step lighter); nothing else moves.
- **Narrow panes**: what gives way, in order: the place chip's text (icon stays), `コマンド`'s word
  (icon stays, tooltip keeps the word), pins beyond the first into a `…` menu. The mark, the name
  (truncated) and the sidebar buttons always stay.
- **The project menu** (slot 1): a filterable list of projects (mark, name), `No project` first, the
  pane's project checked; picking one opens it in this pane (Q3 for what happens to the tabs). It
  also has `Open in new window` and `Split right` for the pane's project.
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

- **`+` and pins** run for the pane's project and place: `New thread` opens the New thread tab in this
  pane starting in the pane's project; a shell opens a terminal tab **in this pane** in the project's
  folder on the picked host (the hosts the project is set up on first, the last used one preselected);
  a host the project is not set up on offers to set it up there
  ([projects across hosts](projects-across-hosts.md)). The new tab is a tab of the pane's project.
- **No project pane**: `New thread` starts a quick thread; a shell opens in the host's default folder;
  pins that need a project show greyed, as a pin whose target is missing does.
- **Right sidebar**: the pane's project at its place ([pane-sidebars](pane-sidebars.md)).
- **Commands**: the project's quick commands, then the global ones.
- **Keyboard**: `terminal.new` and the other pane commands act on the focused pane's project, never on
  the front tab's folder.

# Opening a thread from the sidebar

(Also from the Inbox, search, a notification, the dashboard.)

1. If the thread's tab is open in this window, that tab comes to the front (its pane is focused).
2. Else, if a pane of the thread's project is open in this window, the thread opens there as a tab
   (the preview-tab rule of the sidebar still holds).
3. Else **the focused pane opens the thread's project** (its header changes to it) and the thread opens
   in it. The tabs the pane had stay, now shown with their project's mark, so nothing is hidden.

A thread's tab lives in one window at a time: if it is open in another window, that window comes
forward with the tab in front.

# A project remembers its tabs

- Each project keeps the tabs of the last pane that had it open: their order and the one in front.
- Opening the project in a pane that has none of its tabs (a new pane, a new window, the header menu)
  brings those tabs back, the one in front last in front.
- The same project may be open in two panes, each with its own tabs; the memory is whichever changed
  last.
- The memory is kept with the window layouts, across restarts. A tab whose thread, terminal or file
  is gone is dropped from it.

# The New thread tab

There may be one New thread tab per pane (Q4). It starts in the pane's project; picking another
project on it turns it into a tab of that project (it then shows that project's mark) and leaves the
pane as it is.

# Every window

A pop-out window has the same panes, header rows and split tree as the main window
([open-in-new-window](open-in-new-window.md)). Each window saves its own layout.

# Migration of saved layouts

Once, when the new layout format is first read (`zomfy.tab-layout.v1` → v2):

- **The main window**: each pane takes the project of the tab it showed in front, by today's rules
  (the front tab's set; for a browser tab, the pane's most recently shown tab that had a set); a
  quick thread or the no-project set gives No project; nothing gives No project.
- The pane **keeps the tabs of that project** (today's shown set) and its browser tabs. The tabs it was
  hiding (other sets) move into their projects' memory, so the screen looks as it did and nothing is
  lost; if a project's memory is already filled by another pane, the pane with the more recent front
  tab wins.
- **A pop-out window's layout** (today keyed by its workspace id) becomes that window's layout, every
  pane taking the workspace's project.
- **Right sidebars** (`zomfy.pane-sidebars.v1`) keep their state under the new pane keys.
- **Pins** (`newTabPins`) are unchanged.
- The old key is left in place for one release, then removed.

# What it does not do

- No moving threads between hosts ([decision](../decisions/projects-open-as-panes.md), "Not decided
  here").
- No sorting of tabs by project and no warning about tabs of other projects.
- The dashboard window stays as it is.

# Open questions

These need the person's decision; the spec is written with the recommendation (R).

- **Q1. Which folder a project pane's tools use.** (A, R) The pane stores a **place**, a host and folder
  of its project: the main checkout on the last used host by default; changed by the place chip, and
  by opening one of the project's threads from the sidebar (an explicit act), never by a tab coming to
  the front. (B) Always the main checkout on the last used host; worktrees only through the sidebar's
  panels. (C) The front tab's folder when that tab is of the pane's project: simplest, but it is the
  front-tab rule again and the proposed R12 rules forbid it.
- **Q2. "Shortcuts" in the header row.** Nothing in the app is called that today (the tab strip has
  pins and `コマンド`). (A, R) Leave the slot out until there is a feature; (B) a menu of the pane's
  keyboard shortcuts; (C) another name for the pins.
- **Q3. Opening another project from the header menu.** (A, R) The pane's tabs of its old project go
  into that project's memory and leave the pane; the new project's remembered tabs come in; tabs of
  other projects stay. (B) As from the sidebar: all tabs stay, marked.
- **Q4. The New thread tab.** (A, R) One per pane, starting in the pane's project. (B) One per window, as
  today, moving to the pane whose `+` asked for it.
- **Q5. The floating panel.** (A, R) It becomes one project pane (header row, tabs, `+`), not split.
  (B) It goes away; a small window does its job.

# Acceptance

- Two panes, storefront and billing-api: each header shows its project; `+` → a WSL shell in the
  storefront pane opens a WSL terminal tab there and the header still shows storefront.
- Dragging a billing-api tab into the storefront pane: the tab shows billing-api's mark; the header,
  `+` and sidebar stay storefront.
- Opening a thread from the sidebar: its open tab comes forward; else it opens in a pane of its
  project; else the focused pane's header changes to its project and the old tabs stay, marked.
- Closing storefront's last pane and opening storefront again brings its tabs back.
- A saved layout from before shows the same tabs in each pane after the first start, each pane's
  header showing the project it had in front.
- A pop-out window can be split and each of its panes has a header row.
- `bun run typecheck`, the desktop tests (the migration and the open-a-thread rules have unit tests)
  and `bun run arch:check` pass; a preview shows the header row in one, two and three panes and in a
  narrow pane.

[^decision]: Decision: projects open as panes
[^vocabulary]: Decision: one word per thing (amended)
[^as-is]: Panes and windows (as-is)

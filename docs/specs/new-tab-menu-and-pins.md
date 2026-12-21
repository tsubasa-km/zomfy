---
type: Spec
title: Adding a tab — the "+" quick pick, pins in the header row, new threads and terminals in the pane's project
description: The tab strip's "+" opens the quick pick of what the pane can open; any leaf can be pinned as a button in the pane's header row; everything the "+" and the pins open opens as a tab of this pane, for the pane's project at the tools' folder, a terminal on the picked host in the project's folder there.
status: stable
x-zomfy-implementation: in-progress
tags: [desktop, tabs, terminal, chat, panes]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T12:00:00Z" }
sources:
  - { id: decision, resource: "/decisions/projects-open-as-panes.md", title: "Decision: projects open as panes" }
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: project panes" }
  - { id: today, resource: "/specs/panes-as-workspaces.md", title: "Spec today: the + quick pick and pins" }
  - { id: as-is, resource: "/refactor/as-is/panes-and-windows.md", title: "Panes and windows (as-is)" }
---

# Problem

The `+` and the pins acted on the workspace of the pane's front tab. A shell of another host opened in
a folder of that host, its tab came to the front, and the whole pane switched to that folder: the next
`+` acted there.[^as-is] With [project panes](project-panes.md) they act on the pane's project.[^decision]

# What it does

## The "+"

- The `+` is the last item of the tab strip, after the tabs; it is the strip's only button.
- It opens the quick pick of [panes-as-workspaces](panes-as-workspaces.md#the--quick-pick)
  unchanged: one search field, `New thread` first, the pins, then the cascading **Terminal**, **Agent**
  and **Panel** menus, the same search, keyboard and icons.[^today] Where that spec says "the pane's
  context" or "the pane's workspace", read **the pane's project at the tools' folder**
  ([project panes](project-panes.md#the-tools-folder)): the folder of the project's thread last in front.
- **Everything opens as a tab of this pane**, and as a tab of the pane's project, whatever its host:

| Leaf | Opens |
|---|---|
| `New thread` | The pane's own New thread tab, starting in the pane's project at the tools' folder |
| A shell (`Terminal › …`) | A terminal tab at once: on the tools' folder's host, in that folder; on another host the project is set up on, in its main checkout there. Those hosts are listed first, the tools' folder's host preselected (the default pin). A host the project is not on offers `Set up {project} on {host}…`; until then, its shells open in that host's default folder, as tabs of the pane's project |
| `Other folder…` | The New terminal dialog: host, folder (the project's folders on that host first, then other projects'), shell; the tab opens in this pane, as a tab of the project whose folder was picked |
| An agent's entry | Its thread in the pane's project at the tools' folder (no agent opens in a terminal: [agents only as chats](agents-only-as-chats.md)) |
| A quick command, a workflow | The pane's project's |
| A panel, the browser | A tab of this pane; a panel shows the pane's project |

- **No project pane**: `New thread` starts a quick thread; shells open in the host's default folder;
  project-only leaves (quick commands and workflows of a project, project panels) are greyed.

## Opening a thread of the project

Asked by the person on 2026-12-21: the `+` also opens a thread the project already has.

- A **`Threads`** branch, second in the top level after `New thread` (before the pins), with a
  speech-bubbles icon. Its submenu lists the pane's project's threads, **most recent first** (when a turn
  last started or ended, else when the thread was made, as the sidebar orders them), each with its
  agent's icon and its title.
- Typing in the quick pick's field finds them like any leaf (`Threads › <title>`), so the list is
  filtered by typing.
- Listed: the project's threads on every host it is on. Left out: **archived threads** (the tab strip
  hides them; the sidebar's Archived shelf opens them), side chats (they have no tab), and workflow-step
  and bot chats (the sidebar leaves them out too).
- Picking one: a thread already open in this window comes to the front where its tab is (as the field's
  open-tab rows do), one another window holds comes to the front there; any other opens as a new tab at
  the end of **this** pane, in front.
- A thread cannot be pinned. A No project pane, or a project with no listed thread, has no `Threads` row.

## Pins

- Any leaf can be pinned, at any depth, with the ids of
  [panes-as-workspaces](panes-as-workspaces.md#pins-any-leaf) (`shell:default`, `shell:<host>:<shell>`,
  `chat:<agent>`, …), without the removed `agent:<agent>`, `prompt:<agent>` and `refresh-agents`, which
  a settings revision drops once ([agents only as chats](agents-only-as-chats.md)).
- **Pinned leaves are buttons in the pane's header row** after the project's name
  ([project panes](project-panes.md#the-header-row)), no longer after the `+` in the tab strip. Each
  shows the leaf's own icon (agent entries add a short label); its tooltip is the full name;
  right-click offers `Unpin`. Pinned leaves also stay at the top of the `+` quick pick.
- A pin runs its leaf **for the pane's project**: a pinned PowerShell 7 opens PowerShell 7 in the
  tools' folder (on this computer: the folder there), as a tab of this pane.
- A pin whose target is not there now (its host not connected, a quick command of another project, a
  No project pane) shows greyed with its kind's icon; it is never removed by itself.
- Pins are one ordered list for the window, `newTabPins` in settings, as today; every pane shows the
  same pins, each acting on its own project (decided 2026-12-05).
- `` Ctrl+Shift+` `` opens the default terminal in the focused pane's tools' folder at once.

## New terminal dialog

As today, except: it opens from `Other folder…`; its host and folder default to the tools' folder;
its folder lists the pane's project's folders first; the terminal opens as a tab of this pane.

# Changes from today

| | Today | With project panes |
|---|---|---|
| Acts on | the front tab's workspace | the pane's project at the tools' folder (follows only its threads) |
| A shell of another host | opens in that host's folder and the pane switches to it | a tab of this pane; the pane stays |
| Pins | after `+` in the tab strip | in the header row |
| The window-wide strip with no workspace | a `+` that opens New thread, no pins | gone: every pane has a project or No project |

# Acceptance

- A storefront pane: `+` → `Terminal › WSL › Ubuntu` opens a WSL terminal tab in that pane; the header
  still shows storefront and the next `+` still acts on storefront.
- Pinned buttons show in the header row of every pane, none in the tab strip; a pinned shell opens in
  each pane's own project.
- A No project pane: `New thread` starts a quick thread; a quick command pin is greyed.
- A project pane: `+` → `Threads` lists the project's unarchived threads, latest first; typing a title's
  words finds one; picking a thread not open opens it as a tab of this pane, picking an open one brings
  its tab to the front.
- `bun run typecheck` and the desktop tests pass; the leaf-to-folder rules and the pin helpers have unit
  tests; a preview shows the header pins in two panes.

[^decision]: Decision: projects open as panes
[^today]: Spec today: the + quick pick and pins
[^as-is]: Panes and windows (as-is)

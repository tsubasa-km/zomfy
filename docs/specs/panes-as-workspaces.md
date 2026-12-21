---
type: Spec
title: A split pane shows one workspace's tabs at a time, and its "+" is a quick pick
description: Each split pane of the window's tabs works in the workspace of the tab it has in front and shows only that workspace's tabs, or the set of no project when a thread of no project is in front (browser tabs show in every set), keeping every other set to bring back; its "+", pins and right sidebar act on it, and the "+" opens a filterable quick pick shaped as a tree of Terminal, Agent and Panel.
status: deprecated
superseded_by: /specs/project-panes.md
x-zomfy-implementation: done
tags: [desktop, tabs, panes, sidebar]
generated: { by: "claude-code/opus-5.5", at: "2026-11-27T12:00:00Z" }
---

> Replaced by [project panes](project-panes.md) (plan leaves P6c to P9, 2026-12-06), after the [projects open as panes](../decisions/projects-open-as-panes.md) decision: a pane keeps a stored project and shows all its tabs, and the sets below are gone. The `+` quick pick's tree, search, keyboard and pin ids described here still hold.

# Problem

The main window holds the tabs of every workspace in one split tree of panes. What a pane's `+`,
its pinned buttons and its right sidebar acted on was the workspace of the tab it had in front, so
it changed with every click on a tab: two panes side by side could not each stay "the project A
pane" and "the project B pane", and a pane showing a chat of another project quietly moved its
`+` there. On the "New thread" tab, which belongs to no workspace, the window had no workspace in
front at all, so the pane offered only a `+` that opened the New thread tab again, which was
already open: the `+` did nothing.

The `+` menu itself had grown into a long list of nine sections, read top to bottom.

# The model

Zomfy is used in one thread at a time: the person stays in one chat, and the window follows them
from thread to thread. The person does not manage a pane's workspace: **a pane's context follows
the tab it has in front.** Open a thread of project A in a pane and the pane works in A; open a
thread of project B there and it works in B.

This supersedes the first version of this spec, where each pane kept an explicit, saved context
(`TabGroup.context`), set by its first tab, by a picker at the start of its tab strip, or by going
to a thread from outside the strip, and kept whatever tab was clicked. That context and its picker
are gone.

## A pane's workspace (its context)

- Every pane (leaf group) of the main window's tabs has a **context**: a project's workspace (which
  brings its project and host), or **none**. It is worked out from the pane's tabs each time
  (`resolvePaneContext` in lib/pane-context.ts), not saved.
- The floating panel's and a pop-out window's panes always have that panel's or window's
  workspace.

How it is worked out: each tab belongs to a **set**, and the pane's set is its front tab's.

- A chat, terminal, file or panel of a project's workspace (a worktree included) belongs to that
  workspace's set.
- A chat or terminal of **no project** (a quick thread in its scratch folder, any thread whose
  workspace has no project) belongs to the **no-project set**.
- The **New thread tab** belongs to the set of where it starts: the workspace it came from, else
  the picked project's main checkout on the picked host when that is in the window, else (No
  project picked) the no-project set.
- A browser tab, and a tab whose workspace is not in the window now (its host not back yet, popped
  out, deleted), belong to no set.

Then:

1. **The front tab's set**, when it has one.
2. When the front tab has none (a browser tab), the pane **keeps the last set it had**, so its `+`
   and sidebar still work there. The last set is kept in memory for the pane while the window is
   open.
3. With no last set (a pane just restored or made by a split onto such a tab): the set of the
   pane's most recently shown tab that has one, then of its other tabs.
4. Else none.

The pane's **context** is its set's workspace; the no-project set and none give context none.

This replaces the first rule of this spec that tabs of no workspace (the New thread tab with no
place, quick threads) lived in the pane's current set: a New thread of no project in a pane showing
storefront left storefront's tabs on screen and its sidebar card marked open, though the thread in
front had nothing to do with storefront.

## What the context does

- **`+` and pins.** Everything a pane's `+` quick pick and pinned buttons open opens in the pane's
  context, as a tab of that pane. With context none, only what needs no workspace is offered: new
  chats (the New thread screen without a place) and `New Terminal…` (the dialog on the first
  connected host); the pins needing a workspace hide in that pane.
- **New chat.** `New {agent} Thread` and `New thread` open the New thread tab in this pane (moving
  it here if another pane had it) prefilled with the pane's context as where it starts.
  `New {agent} Thread` starts that agent in this tab only; `New thread` starts the Settings default
  agent, and a pick in its composer lasts for that tab only (decided 2026-12-21,
  [project panes](project-panes.md#the-new-thread-tab)). An agent the host cannot run gives way to
  the Settings default, then Claude.
- **Right sidebar.** The pane's sidebar shows its context's workspace (replacing that rule in
  [pane-sidebars](pane-sidebars.md)). With context none, the pane has no sidebar and no toggle.
- **The drawer** stays the front tab's: it holds that tab's terminals.

Nothing at the start of the tab strip marks the context: the tab in front, and its sidebar, are the
mark.

## One workspace's tabs at a time

A pane holds the tabs of one workspace at a time: its context's **set**. Several threads, terminals
and files of that workspace sit side by side as tabs (two storefront threads, a storefront
terminal). To see two workspaces at once, the person splits the pane.

- **The strip shows the set**: the pane's tabs of its set, plus its tabs of no set (browser tabs),
  which belong to the pane and show in every set. With the no-project set in front the strip shows
  the pane's quick threads and other threads of no project, and the New thread tab while No
  project is picked on it.
- **Other sets are kept, not closed.** A pane keeps every tab it holds, in its order, with each
  workspace's set remembered (`tabOrder` and `recentTabIds` of the pane, as before). The strip hides
  the tabs of other workspaces.
- **Going to no project replaces the set too.** Opening a quick thread, or picking No project on
  the New thread tab, in a pane showing storefront brings the no-project set to the front:
  storefront's tabs wait hidden, and the sidebar marks the No project card as the one the pane
  shows. Opening a storefront thread (or picking storefront on the New thread tab) brings
  storefront's set back.
- **Going to another workspace replaces the set.** Opening a thread of billing-api in a pane showing
  storefront (from the sidebar, the Inbox, search, a notification) brings billing-api's tab to the
  front of that pane, so the pane now shows billing-api's set; storefront's tabs wait hidden.
  Opening a storefront thread again brings storefront's set back, as it was left. The sidebar's
  preview tab rule still holds: a thread only looked at replaces the pane's preview tab.
- **Closing a tab** brings the most recently shown tab of the same set to the front; when the
  set's last tab closes, the pane falls back to the set of its most recently shown other tab.
- **Dragging a tab of another workspace into a pane** switches that pane to the dragged tab's
  workspace (the dropped tab comes to the front, as any drop does). A drop is a deliberate act, so
  it is honoured rather than refused; the pane's other set stays kept.
- **Keyboard** tab switching (`Ctrl+Tab`, `Ctrl+1…9`) and the strip's own commands ("Close Other
  Tabs", "Close Tabs to the Right") act on the set shown. The `+` quick pick's "Switch to tab" finds
  the tabs of every set; picking a hidden one brings its set back.
- The floating panel and a pop-out window are one workspace already: nothing is hidden there.

# The "+" quick pick

The `+` opens a quick pick: one search field at the top and, below it, a **tree** of what the pane
can open. This replaces the flat list with Terminal, Agent and Panel scope chips of the first
version: the tree's top level is those three, so there is nothing to narrow by.

## The tree, as cascading menus

With an empty field the list holds the top level only, as a desktop menu does:

1. **`New thread`** (a pen-on-page icon, as the left sidebar's), highlighted, so `+` then `Enter`
   starts a thread. It opens the New thread screen in this pane with the pane's context as where
   the thread starts, with the Settings default agent. It cannot be pinned.
2. The **pinned** items, in pin order.
3. **Terminal**, **Agent** and **Panel**, each a row with a chevron at its end.

Hovering a branch row (or `→` on it) opens its children in a **submenu to its side**, to the right,
or to the left when there is no room on the right. A branch inside a submenu (a host, an agent)
opens the next one beside it the same way. Moving the pointer diagonally from a branch row into its
submenu, across other rows, does not close it: the submenu stays while the pointer heads for it
(a short grace before another row's hover takes over). Hovering a leaf of the same menu closes
deeper submenus after that grace. `←` or `Escape` closes the deepest open submenu; `Escape` with
none open closes the quick pick. A click or `Enter` on a leaf runs it.

| Branch | Inside |
| --- | --- |
| **Terminal** | One branch per connected host (none when there is only one host: its shells sit right under Terminal), holding that host's shells, its **default shell first** (the host's `defaultShellId`, else the first detected); then the quick commands (project's, then global), each saved SSH login, `SSH connections…`, and last `Other folder…` (the New terminal dialog, to pick another host, folder or shell). A WSL distro is a host of its own. |
| **Agent** | One branch per agent the host has (Claude, Codex, OpenCode, GitHub Copilot…), its icon and name; inside, `New thread` (a chat with it). After the agents: the project's workflows (`Run {name}…`). (`In a terminal`, `With a prompt…` and `Refresh Agents` were removed on 2026-12-10: [agents only as chats](agents-only-as-chats.md).) |
| **Panel** | `New Browser Tab`, then the workspace panels as tabs |

A shell opens a terminal tab on its host in the pane's workspace folder when the pane's workspace
is on that host, else in that host's default folder (its first project's main checkout, as the
dialog picks), at once, with no dialog.

**Each row has its own icon**, so rows are told apart before they are read: each shell its own
mark (PowerShell 7 and Windows PowerShell as the PowerShell chevron in their two blues, Command
Prompt a black `C:\`, Git Bash Git's orange diamond, a login shell `$`), a host its machine (a
monitor for this computer, a penguin mark for a WSL or Linux host, a server for others), SSH logins
a server, each agent and its entries the agent's own icon as elsewhere in the app. The marks are
small inline drawings, not a new dependency.

An entry that cannot run now (a chat agent whose CLI has no ACP mode or is not installed) stays
in its place, greyed and inert; why is its tooltip, never a sentence on the row. An agent with
nothing runnable is greyed as a whole.

## With a query

Typing turns the tree into a flat list of the leaves that match (every character in order,
case-insensitive, on the name or on its English name in a translated window), best first: a name
that starts with the query, then one with a word that does, then one that contains it, then a
scattered match; pinned items first among equals. Each row shows its path before the name in muted
text (`Agent › Codex ›`), and the matched characters in full contrast. Branches do not match on
their own; searching `codex` finds the leaves under Codex, whose names carry the agent's name.

The query also offers, as before: the matching open tabs (`Switch to tab`) first; then the matching
files of the workspace (`Open file`) and the query as a URL or a search (`Open URL`, `Search
Google`).

## Keyboard

- The field has focus when the quick pick opens; typing filters.
- `↑` / `↓` move the highlight within the menu or submenu the keyboard is in (wrapping); `Enter`
  runs a leaf, or opens a branch's submenu and moves into it.
- `→` opens the highlighted branch's submenu and moves into it; `←` closes the submenu the keyboard
  is in and returns to its branch row; `Escape` does the same, or closes the quick pick at the top.
- The highlighted leaf shows its pin button; `Alt+P` pins or unpins it.

## Pins: any leaf

**Every leaf of the menus can be pinned**, at any depth: a shell (`Terminal › PowerShell 7`,
`Terminal › <host> › Git Bash`), an agent's entries (`Agent › Codex › New thread`), a panel, the browser, a quick command, an SSH
login, `SSH connections…`, `Other folder…`, a workflow. A branch (Terminal,
Agent, Panel, a host, an agent) cannot, and neither can `New thread` (the strip's `+` is one press
away). The highlighted or hovered leaf shows the pin button at its right; a pinned one a filled pin
that unpins on press. This supersedes the list of unpinnable items in
[new-tab-menu-and-pins](new-tab-menu-and-pins.md).

- A pinned leaf is a button in the tab strip after `+`, in pin order, with the leaf's own icon
  (the shell's mark, the agent's icon, the panel's icon); the agent entries also show a short
  label. Its tooltip is the leaf's full name. Pressing it runs that exact leaf for the pane's
  workspace, with no menu: a pinned PowerShell 7 opens PowerShell 7 in the pane's workspace folder.
  Right-clicking it offers `Unpin`.
- Pinned leaves are also listed at the top of the `+` menu, under `New thread`.
- **Ids that last**: a pin is a stable id kept in `newTabPins`, made of what the leaf is, not where
  it sits in the menu: `shell:default` (the pane's host's default shell), `shell:<host id>:<shell id>`
  (that shell on that host; the host id is URI-encoded, as a WSL host's has a colon), `chat:<agent>`,
  `command:<id>`, `workflow:<id>`, `ssh:<id>`, `ssh-connections`, `terminal-dialog`, `browser`, and
  the panels' own ids.
- **A pin whose target is not there now** (its host not connected, the shell gone, an agent the
  host cannot run, a quick command or workflow of another project) stays pinned and shows as a
  greyed, inert button with its kind's icon; its tooltip names it and says it is not available now.
  It is never removed by itself; `Unpin` removes it.
- **The default pin is the default terminal**, `shell:default`: the default shell of the pane's
  host (its `defaultShellId`, else the first detected), opened at once in the pane's workspace
  folder. It replaces the generic Terminal pin, whose menu is gone; a saved `terminal` pin becomes
  `shell:default` once (`settingsRevision` 2). In the Terminal branch, the pane's host's default
  shell row is that pin; the other shell rows pin their own host and shell.
- `` Ctrl+Shift+` `` still opens the default terminal at once.

With a query in the `+` quick pick, a shell lists with its path (`Terminal › WSL › Ubuntu` on a
host branch, `Terminal › PowerShell 7` on one host).

# What it does not do

- No context for the floating panel or a pop-out window (they are one workspace already).
- No host-only context (a host without a folder); none means the local host's defaults.
- The New thread tab stays one for the window; it moves to the pane whose `+` asked for it.
- No sorting of tabs by context and no warning when a pane holds tabs of other workspaces.
- No way to set a pane's context by hand: it is the front tab's.

# Acceptance

- A pane showing storefront's tabs: opening the New thread tab there with No project picked shows
  only the no-project set (the New thread tab and quick threads), and the sidebar's No project card
  carries the open-pane bar, storefront's none; opening a storefront thread brings storefront's tabs
  back.
- A pane showing a thread of project A: `+` → `New Terminal…` defaults to A, the sidebar shows A.
  Clicking a tab of project B in the same pane turns both to B.
- Two panes side by side, each showing a project's thread: each pane's `+` and sidebar act on its
  own front tab's project.
- With a browser tab in front, the pane keeps the context it had: `+` opens the quick pick and
  `New Claude Thread` opens the New thread screen prefilled with that project. With a quick thread
  in front, the pane's context is none.
- The tab strip has no mark or picker before the tabs.
- A pane with storefront tabs open: opening a billing-api thread from the sidebar shows only
  billing-api's tabs (and tabs of no workspace) in that pane; opening a storefront thread again
  shows storefront's tabs as they were. Two storefront threads sit side by side as tabs.
- Dragging a billing-api tab into a pane showing storefront switches that pane to billing-api.
- The quick pick is a cascading menu: `New thread` and the pins first, then Terminal, Agent and
  Panel, whose submenus open to the side on hover or `→` and stay open while the pointer moves
  diagonally into them; `←`/`Escape` close them; typing lists the matching leaves with their path
  in the main list; each shell, host and agent has its own icon; a disabled entry has no sentence
  under it.
- `bun run typecheck` and the tests pass; the context resolution, the scope cycling and the
  matching have unit tests.

---
type: Spec
title: "Opening a project opens its threads as tabs, the most recent in front"
description: "When a pane opens a project, the project's threads come up as tabs of that pane, the most recently active one in front; when the project is opened by a thread (a thread dragged from the sidebar to a pane's edge, or clicked with no pane of its project open), that thread is in front and the project's other threads are tabs beside it. Which threads count, a limit, their order, closed tabs, projects already open elsewhere and the cost of many tabs are settled here."
status: stable
x-zomfy-implementation: done
tags: [desktop, panes, tabs, projects, sidebar]
generated: { by: "claude-code/opus-5.5", at: "2026-12-21T00:00:00Z" }
sources:
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: a split area opens a project" }
  - { id: drag, resource: "/specs/project-drag-to-panes.md", title: "Spec: drag a project onto a split area" }
  - { id: sidebar, resource: "/specs/threads-under-projects.md", title: "Spec: threads under projects (the sidebar's cards)" }
  - { id: windows, resource: "/specs/open-in-new-window.md", title: "Spec: every window has project panes" }
  - { id: switching, resource: "/specs/fast-switching-and-chat-bottom.md", title: "Spec: fast switching (kept chats per pane)" }
---

# Goal

In the person's words (2026-12-21):

> When I open a project, I want all its sessions to come up as tabs, with the most recent session in
> front. When I open a project by dragging a session (from the sidebar), that session should be in
> front, with the project's other sessions open as tabs too.

"Session" here is a thread (a chat). This spec changes what a pane holds right after it opens a project;
it changes nothing else about [project panes](project-panes.md).

# Today (from the code at v0.2.93)

- **What "opening a project" is.** A pane opens a project when the person picks it in the pane's header
  menu, drops a project card on the pane's middle, drops one on a pane's edge (a new pane), picks
  `Split right` in the header menu (a new pane of the same project), opens a pane in a new window, or
  clicks a thread in the sidebar (also Inbox, search, a notification) while no pane of the window opens
  that thread's project: then the focused pane switches to it (`app/pane-projects.ts`:
  `switchPaneProject`, `openProjectBeside`, `openProjectPane`).
- **What comes in.** Only the project's **remembered set**: the tabs the last pane that left the project
  held (threads, terminals, files, browser and panel tabs, tabs of other projects, the New thread tab),
  with its front tab in front (`takeRememberedTabs`). A project with nothing remembered opens an
  **empty** pane. The project's other threads are not opened.
- **A thread opening its project.** A thread clicked in the sidebar with no pane of its project opens
  that project in the focused pane (remembered set), then the thread is added and brought to the front,
  as the sidebar's preview tab (`app/thread-navigation.ts`: `previewSession`).
- **A thread dragged from the sidebar** (`TabGroupPane.tsx`, `sidebarDrag` drop) goes where the drop
  says: onto a pane's tab row or middle it becomes a tab of that pane, **whatever the pane's project**
  (it then carries its project's mark); onto an edge it opens a new pane holding only that tab, and the
  new pane takes the thread's project (`adoptPaneProjects` gives a pane with no project the project of
  its front tab). The project's other threads are not opened.
- **Cost of a tab.** A chat tab costs nothing until it is shown: the transcript is replayed from the
  daemon (`session/load`) the first time the tab is in front (`TabGroupPane`: `ensureSessionLoaded` of
  the active chat), and a pane keeps at most five chats mounted (`KEPT_CHATS_PER_PANE`). The thread
  records themselves are already in the window: the sidebar lists them.

# The change

When a pane **opens a project** (any of the ways above), it opens with:

1. the project's **remembered set**, as today, in its order; then
2. the project's **threads** (as defined below) that are not tabs anywhere yet, added after it, in the
   sidebar card's order (pinned first, then by latest activity), up to the limit.

The tab in front is:

- **the thread that opened the project**, when one did: a thread dragged from the sidebar onto a pane's
  edge or onto an **empty** pane (decision 4), or a thread clicked (sidebar, Inbox, search, notification)
  while no pane of its project is open;
- otherwise **the project's most recently active thread** (latest turn started or ended, else made),
  even when the remembered set had another tab in front;
- a project with no threads and nothing remembered still opens empty, as today.

**No project** opens no threads but the one that opened it: its threads (quick threads) have no card of a
project to follow, and the person asked about projects.

The tabs are ordinary tabs: closing, moving, pinning and dragging work as for any tab. The pane's
project, header, tools' folder and memory work as in [project panes](project-panes.md). The tabs added
are permanent tabs, not the sidebar's preview tab (the clicked thread keeps today's preview rule).

## Which threads count

Exactly the **top-level rows of the project's sidebar card** ([threads under projects](threads-under-projects.md#what-the-list-holds)):

| Thread | Opened as a tab | Why |
|---|---|---|
| The person's own threads of the project, in its main checkout or any of its **worktrees** | yes | They are the card's rows |
| On **another connected host** the catalog project is set up on | yes | One card holds every host's threads; the tab runs on its own host |
| On a host not connected now | no | Not listed in the window |
| **Archived** | no | The person put them away; they sit on the Archived shelf |
| **Helpers** (`parentId`: threads another thread started, `split_work` parts) | no | They fold under their parent; their parent's tab reaches them |
| **Side chats** (`sideOf`) | no | They have no tab; they show in the drawer |
| **Workflow steps** (`origin: workflow`) | no | They fold under the thread that started the run |
| **Bot chats** (`origin: bot`) | no | They live on the Bots page |
| The Manager and the floating panel's threads | no | Not of any project |

A thread of the project that waits for the person (it glows in the sidebar) is counted like any other: its
place comes from its activity.

## The limit

At most **10 threads** are opened (the first 10 rows of the card: pinned, then most recent), plus the
thread that opened the project when it is not among them. The others stay in the sidebar, one click away.
Tabs already in the remembered set do not count against the limit.

## Order

Remembered tabs first, in their remembered order; then the added threads in the card's order. The order is
set once, when the project opens: later activity does not reorder the tabs (a tab that moves by itself
breaks the person's memory of where it is).

## A project already open

- **In a pane of this window**: a thread or project opened from the sidebar moves the focus to that pane,
  as today; nothing is added to it. Picking the project in another pane's header menu (two panes of one
  project) opens the new pane with its remembered set and the project's threads that are **in no pane of
  this window**: a tab lives in one pane.
- **In another window**: a thread whose tab another window holds is not added (a tab lives in one window,
  [open in new window](open-in-new-window.md)); the rest are.
- **`Split right`** of a pane's own project: the new pane takes the remembered set and threads in no pane,
  which is usually none: the threads stay in the pane they are in.

## Reopening after closing tabs

Closing a thread's tab means "not now", not "never": the next time the project is opened, the thread is
among its threads again and comes back (within the limit). A thread the person does not want back is
archived. While the project stays open in a pane, nothing comes back by itself.

## Memory and performance

- Opening a project with 10 threads adds 10 tabs to the strip; **only the front tab's transcript is
  replayed**. The others replay the first time they are shown, as today, and at most five chats per pane
  stay mounted. Opening a tab starts no agent: `session/load` runs only for a shown tab.
- No new request is made to the daemon: the threads are those the window already lists.
- The memory saved with the layout grows by the added tab ids only.

# What it does not do

- No change to restoring a saved layout at start: the panes come back as they were.
- No threads are added to a pane that keeps its project (a new thread made elsewhere, activity in an
  unopened thread): only opening a project adds them.
- No change to a thread dragged onto the tab row or middle of a pane that holds tabs: it is added as a tab
  there, the pane keeps its project (decision 4).
- No sorting or grouping of tabs after they open; no setting for the limit (decision 2).

# Decisions

Answered by the person on 2026-12-21, each as recommended; the spec above is written to them.

1. **The tab in front when the project remembered one**: the most recent thread; the remembered front tab
   is used only when the project has no thread.
2. **The limit**: 10, fixed, no setting.
3. **Old threads**: no age rule; the limit and archiving are enough.
4. **A thread dropped on the middle or tab row of a pane**: added as a tab there, the pane keeps its
   project, as today; on an **empty** pane it opens the thread's project there, like an edge drop.
5. **Closed tabs** come back the next time the project opens.
6. **Helpers and workflow steps that wait for the person** are not opened; their parent's tab leads to
   them.
7. **Opening a project in a new window** follows the same rule, minus threads other windows hold.

# Acceptance

- A project with threads A (newest), B, C and nothing remembered, picked in a pane's header menu: the pane
  shows tabs A, B, C in the card's order, A in front; only A's transcript is replayed (B and C replay when
  clicked).
- The same project with 15 threads: 10 tabs open, the 10 the card lists first.
- Thread C dragged from the sidebar onto a pane's right edge: a new pane of the project opens with C in
  front and A and B as tabs.
- Thread C dragged onto an empty pane: that pane opens the project, C in front, A and B as tabs.
- Thread C clicked in the sidebar with no pane of its project open: the focused pane switches to the
  project, C in front, A and B as tabs.
- An archived thread, a helper, a workflow step and a bot chat of the project are not opened.
- With A open in another window, opening the project in the main window opens B and C only.
- Closing B, switching the pane to another project and back: B is a tab again.
- `bun run typecheck`, the desktop tests (which threads count, the limit, the order, the front tab, tabs
  held elsewhere) and `bun run arch:check` pass; a preview shows a project opening with several tabs and
  its first transcript only.

# As built

On `feat/project-opens-threads` (2026-12-21). The rule is `withProjectThreads` in
`lib/project-threads-to-open.ts`; `app/pane-projects.ts` uses it when a pane switches project, a pane opens
beside (`Split right`, a project card or a thread on an edge) and a thread is dropped on an empty pane
(`dropThreadOnPane`, called from `openChatAt`); `lib/pane-window.ts` uses it for a thread row or project card
released outside the window. Which window holds a tab is `heldInAnyWindow` (`lib/window-holds.ts`).

Checked by `tests/project-opens-its-threads.test.ts` (the rule, and a scenario in the window's layout:
switching, a closed tab coming back, an edge drop, an empty-pane drop, a click) and in a seeded preview: a
storefront thread clicked opened storefront's five threads with it in front and only its transcript loaded;
billing-api picked in the header menu opened its four threads, the most recent in front; a mobile-app thread
dragged to the pane's right edge opened a mobile-app pane with both its threads, the dragged one in front.
Not checked on screen: a real second window (the preview has none) and another host's threads.

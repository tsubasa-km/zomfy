---
type: Spec
title: Drag a tab, a thread or a project out of the window to open it in a window of its own
description: A tab, a thread row or a project card released outside the main window opens its workspace in a window of its own where it was dropped, with the dragged chat in front; a tab's menu and a thread row's menu have Open in new window.
status: stable
x-zomfy-implementation: done
tags: [desktop, windows, drag-and-drop, tabs, sidebar]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Problem

A workspace could be popped out into a window of its own by dragging its pane header out of the
main window. When the header above the tabs went away (tabs became window-wide) and the tab strip's
pane menu went with it, nothing was left that opened a window: a tab, a thread row or a project card
dragged out of the window was simply dropped, and only the board's card menu still had the item.

# What it does

Every drag source of the main window that stands for a workspace opens one when it is released
outside the window (`onDropOutside` of `pointer-drag.ts`, `releasedOutside` in
`lib/new-window-target.ts`). The window opens near where the pointer was released.

| Dragged out | The new window shows |
|---|---|
| A tab (strip or drawer) | The tab's workspace; a chat tab comes to the front there |
| A thread row of the left sidebar | The thread's workspace with that thread in front (a side chat: the chat it came from) |
| A project card | The workspace of the project's latest thread, with it in front ([project-drag-to-panes.md](project-drag-to-panes.md)); a project with no thread: its main checkout |

The same opens from the tab's context menu (Open in New Window) and the thread row's context menu
(Open in new window). A workspace already in a window of its own is brought forward instead, and the
dragged chat comes to the front there. The workspace leaves the main window's tabs while its window
is open, as before (`workspace-window.ts`).

Only the main window opens windows this way; a pop-out window's header still drags its workspace
back onto the main window. The browser preview has no windows, so there nothing happens.

# Acceptance checks

- A chat tab dragged out of the window opens a window there showing that chat.
- A thread row dragged out opens its workspace's window with the thread in front.
- A project card dragged out opens the project's latest thread in a window.
- The tab and thread row menus open the same windows.
- Unit tests (`tests/new-window-target.test.ts`) cover what is outside the window and what each
  source opens.

---
type: Spec
title: A click on a desktop notification opens the app
description: Clicking a desktop notification brings Zomfy forward, from the tray or minimized too, with the thread it is about in front; on Windows this works while the notification is on screen, not from the notification center.
status: stable
x-zomfy-implementation: done
tags: [desktop, notifications, navigation, windows]
generated: { by: "claude-code/opus-5.6", at: "2026-12-24T00:00:00Z" }
sources:
  - { id: person-2026-12-24, resource: "request given by the person on 2026-12-24", title: "The person's request, 2026-12-24" }
  - { id: plugin, resource: "https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/notification/CHANGELOG.md", title: "tauri-plugin-notification changelog: 2.6.0 reports clicks on desktop" }
---

# Problem

A desktop notification said that an agent had finished or needed the person, and a click on it did
nothing. The person had to find Zomfy and then the thread. They asked that a click open the
app[^person-2026-12-24].

# What it does

- A click on any of Zomfy's desktop notifications **brings the app forward**: out of the tray, back
  from minimized, in front of other windows.
- A notification **about a thread** also puts that thread in front, as picking it in the sidebar
  does: Settings and other pages over it close, and a Master chat opens on the Master's page.
- **The window that has the thread comes forward**, so a thread in a window of its own is shown
  there and the main window stays as it is.
- A helper's question, which is named by the thread it works for, opens that thread, where the
  question is asked ([child threads report home](child-threads-report-home.md)).
- A thread that is gone by then, and a notification about no thread (a plugin's, the tray's, the
  test one), only bring the app forward.

# Limits

- **Windows:** the notification plugin reports a click while the notification is on screen, not one
  made later in the notification center[^plugin]. Those need Zomfy's own notifications with a link
  Windows opens (a URL scheme registered at install); left out until it is asked for.
- **After quitting** nothing listens for the click.

# As built

`agent-notifications.ts` sends the thread's id in the notification's `extra`;
`app/notification-click.ts` listens with the plugin's `onAction` in the main window, whose page runs
while it is hidden. `lib/window-forward.ts` restores, shows and focuses a window.

**Checked** by tests with the plugin and the windows faked. **Not checked:** a real click on a real
notification, which only the installed app shows.

[^person-2026-12-24]: The person's request, 2026-12-24
[^plugin]: tauri-plugin-notification changelog

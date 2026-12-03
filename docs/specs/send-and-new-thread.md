---
type: Spec
title: Shift turns a send into "send, then a new thread"
description: Holding Shift changes the composer's send button from the arrow to the New thread mark; clicking it, or pressing Cmd/Ctrl+Shift+Enter, sends and then opens New thread while the thread keeps running. The standing "After sending" setting is gone.
status: stable
x-zomfy-implementation: done
tags: [desktop, chat, composer, keyboard]
generated: { by: "claude-code/opus-5.5", at: "2026-12-01T00:00:00Z" }
---

# Problem

Settings › Editor had an "After sending" choice: stay in the thread, or close its tab and go to New
thread. Whether to watch the reply or move on to the next task is decided per message, not once
for all of them, and a choice hidden in Settings could not be seen from the composer: a send could
take the person away from a thread they meant to watch, or keep them where they did not want to be.

# What it does

The choice is made at the moment of sending, with Shift.

- **Button.** While Shift is held, the composer's round send button changes mark and colour, and stays round: the
  up-arrow in a circle becomes the New thread mark (the same pencil-in-a-square as the sidebar's
  New thread row), and its colour turns from the accent to sky blue. Its tooltip
  says "Send and open a new thread" with the chord (Ctrl+Shift+↵, ⇧⌘↵ on a Mac), and its accessible
  name says the same. A click with Shift sends, then opens New thread; a click without Shift only sends. Shift
  let go, or the window losing focus, turns it back. Every composer shown in the window's panes
  changes at once, not only the focused one's, and a disabled send button (nothing written yet)
  changes the same way, dimmed as it was.
- **Keys.** The send chord plus Shift: Cmd/Ctrl+Shift+Enter, whichever key sends
  (`chatSendKey`). Plain Shift+Enter stays a newline in both choices, as before. An Enter that only
  confirms an IME conversion is never a send, with or without Shift.
- **In a thread.** The message is sent (or queued behind a running turn, from the queue button),
  the thread's tab closes, New thread opens, and a notice with Open leads back to the thread, which
  keeps running in the sidebar.
- **On New thread.** The thread starts in the background and New thread stays, empty and focused,
  for the next one, with the same notice.
- **Where it applies.** The main window's tabs, in any of its panes. Side chats, the floating panel, popped-out
  workspaces and a send that starts a workflow keep their button as it is; there, the chord with
  Shift sends as the plain chord does.

## The old setting

`chatAfterSend` is removed. A saved window loses the key once (settings revision 3); a send without
Shift now always stays in the thread, as the old default did.

# Where it lives

- `apps/desktop/src/lib/chat-send-chord.ts`: which key press sends, and `useShiftHeld`.
- `apps/desktop/src/lib/chat-after-send.ts`: leaving a thread for New thread, and where that applies.
- `apps/desktop/src/components/native-chat/NativeChatComposerBox.tsx`: the button's look.
- `apps/desktop/tests/send-and-new-thread.test.ts`.

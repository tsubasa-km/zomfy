---
type: Spec
title: Links in a terminal open with a click
description: In a terminal a click opens a link, a web link in the default browser and a path in the editor, once it is clear that no double click follows; a double click selects the whole link and a drag selects text. Ctrl+click (⌘ on macOS) opens a web link in an in-app browser tab, and the hand cursor shows only where a click would open the link.
status: stable
x-zomfy-implementation: done
tags: [desktop, terminal, links]
generated: { by: "claude-code/opus-5.5", at: "2026-12-17T00:00:00Z" }
---

# Why

A plain click on a path or URL in a terminal once opened it at the release, so double-clicking a path to
select it, or dragging over it, opened it too. From 2026-12-17 a link opened only with a key held. The
person asked on 2026-12-24 for the plain click back, told apart from selecting: a click opens, a double
click selects the whole link, a drag selects text.

# What it does

| Click | Web link | File path |
|---|---|---|
| plain | default browser | editor, at its line |
| double | selects the whole link | selects the whole path |
| drag, with any key | selects text | selects text |
| `Ctrl` (`⌘` on macOS) | in-app browser tab | editor, at its line |
| `Shift` | default browser | selects text |
| `Ctrl+Shift` | default browser | editor, at its line |

- The clicks and keys mean what they mean on every other web link in the app.
- A plain click opens the link 300 ms after the release, unless the button goes down again before: the
  first half of a double click looks the same until then. With a key held it opens at once.
- A press that moves more than 4 pixels before its release is a drag. Only the left button opens links.
- In a program that takes the mouse (`vim` with the mouse on, `htop`), a plain click is the program's and
  opens nothing; a click with a key held still opens the link.
- `Shift`+click while text is selected moves the selection's end and opens nothing.
- **What shows it**: a link is underlined under the pointer as before. The pointer turns into a hand only
  where a click, with the key held at the time, would open the link: not on a path with `Shift` held, nor
  without a key in a program that takes the mouse.
- The links are the ones a terminal had before: URLs in the text, links a program marks itself (OSC 8),
  and paths the host confirms are files in the terminal's folder.

# Acceptance

- Tests: which clicks open a web link and a path, a plain click that opens only once no second press
  followed, a drag and a double click with and without a key, the other buttons, a program that takes the
  mouse, and `Shift`+click with text selected.
- On screen, in a preview (`scripts/check-terminal-selection.ts`): a click on a URL opens it, a
  double click and a drag open nothing and select, `Ctrl`+click and `Shift`+click open it, and the cursor
  is a hand.

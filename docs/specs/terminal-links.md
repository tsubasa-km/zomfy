---
type: Spec
title: Links in a terminal open with a key held
description: In a terminal a plain click, a double click and a drag are about the text; Ctrl+click (⌘ on macOS) opens a path in the editor or a web link in an in-app browser tab, Shift+click opens a web link in the default browser, and the hand cursor shows only while the held key would open the link.
status: stable
x-zomfy-implementation: done
tags: [desktop, terminal, links]
generated: { by: "claude-code/opus-5.5", at: "2026-12-17T00:00:00Z" }
---

# Why

A plain click on a path or URL in a terminal opened it, so clicking into the text, or double-clicking a
path to select it, opened it too. Terminals with links (VS Code, Windows Terminal) ask for a held key.

Decided by the person on 2026-12-17.

# What it does

| Click | Web link | File path |
|---|---|---|
| plain, double, drag | selects text | selects text |
| `Ctrl` (`⌘` on macOS) | in-app browser tab | editor, at its line |
| `Shift` | default browser | selects text |
| `Ctrl+Shift` | default browser | editor, at its line |

- The keys mean what they mean on every other web link in the app. Only the plain click differs: there it
  opens the default browser.
- `Shift`+click while text is selected moves the selection's end and opens nothing.
- **What shows it**: a link is underlined under the pointer as before. The pointer turns into a hand only
  while the held key would open the link, so the hand never promises a click that does nothing.
- The links are the ones a terminal had before: URLs in the text, links a program marks itself (OSC 8),
  and paths the host confirms are files in the terminal's folder.

# Acceptance

- Tests: which clicks open a web link and a path, a drag and a double click with the key held, and
  `Shift`+click with text selected.
- On screen, in a preview (`scripts/check-terminal-selection.ts`): a plain click and a double click on a
  URL open nothing, the double click selects, `Ctrl`+click and `Shift`+click open it, and the cursor is a
  hand only while a key is held.

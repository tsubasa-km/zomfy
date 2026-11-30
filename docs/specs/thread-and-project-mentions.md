---
type: Spec
title: Drag a project or a thread into a chat to mention it
description: A project card or a thread row dropped on a composer becomes an `@project:` or `@thread:` chip; the person's bubble keeps the chip, and the daemon hands the agent the project's folder on the chat's host, or the thread's title, id, last reply and how to read it with read_session.
status: stable
x-zomfy-implementation: in-progress
tags: [chat, composer, desktop, daemon, drag-and-drop]
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T06:00:00Z" }
---

# Problem

Telling an agent about another project or another thread means typing its path or pasting its id.
A tab dragged onto the composer already becomes a mention (a file, a terminal snapshot, a chat
snapshot; lib/chat-mentions.ts), but the sidebar's project cards and thread rows cannot be dropped
there, and a snapshot of a whole transcript is more than "look at that thread" needs.

# What it does

## Dropping

The composer (`[data-chat-composer-drop]`, lib/chat-composer-drop.ts) is a drop target of the
sidebar's drag channel too, and wins over the pane around it as it does for tabs and files: while a
project card or a thread row is over it, it shows the drop ring; released, a chip is added to the
draft after a space and the caret goes to the composer. A thread dropped on its own composer adds
nothing.

## The mention's text

Mentions travel as text, as every other mention does; the composer and the transcript draw them as
chips with an icon and the name:

| Mention | Text | Chip |
|---|---|---|
| Project | `@project:<name>` | folder icon, the project's name |
| Thread | `@thread:<title>#<session id>` | thread icon, the thread's title |

`<name>` is the project's shown name (its display name, else its name) and `<title>` the thread's
title, each with whitespace, `%`, `@`, `#` and backticks percent-encoded, so the mention is one word.
Clicking a project chip shows the project (its main checkout, as a click on its card does); a thread
chip opens the thread.

## What the agent reads

The transcript keeps the prompt as typed, so the person's bubble shows the chips. The prompt the
agent is handed is expanded by the daemon (`thread-mentions.ts`), as `@mcp:` is:

- `@project:<name>` becomes `` `<name>` (project) `` in the text, with a line after the message:
  ``Project `<name>`: its folder on this host is `<path>`.`` The daemon looks the name up among its
  own projects (display name, else name), so the path is the one on the chat's host. A project not
  set up on that host says so: ``Project `<name>` is not set up on this host.``
- `@thread:<title>#<id>` becomes `` `<title>` (thread) `` with a line:
  ``Thread `<title>` is the Zomfy session `<id>`; read it with the harness read_session tool.``
  When the thread is on the same host, its last reply follows, cut to 300 characters:
  `Its last reply: "…"`.

The lines come after the message, one per distinct mention, before any `@mcp:` instruction lines.
A mention that is not valid percent-encoding is left as typed.

# Acceptance checks

- Dragging a project card onto a chat's composer shows the drop ring and adds a project chip;
  dragging a thread row adds a thread chip; both show as chips in the sent bubble.
- Unit tests: parsing both forms (with spaces and `#` in names), the text a drop inserts, and the
  daemon's expansion for a known project, an unknown one, a thread with an excerpt and one without.

# Out of scope

- Mentioning a project or a thread from the keyboard (the `@` menu).
- Sending the other thread's transcript (dragging its tab still saves a snapshot).

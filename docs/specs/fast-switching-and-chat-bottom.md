---
type: Spec
title: Switching tabs and sets is instant, and a chat always opens at its latest message
description: A pane keeps its recently shown chats mounted behind the tab in front, skipped by content-visibility, so switching tabs or a pane's set shows them in one frame; a chat shown in any way starts at its bottom and follows what grows there until the person scrolls up.
status: stable
x-zomfy-implementation: done
tags: [desktop, tabs, panes, chat, performance]
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T12:00:00Z" }
---

# Problem

Switching a pane between two projects' sets ([panes-as-workspaces](panes-as-workspaces.md)) or
between two chat tabs of one set unmounted the chat in front and mounted the other one: its
transcript's markdown was parsed and rendered again, its composer's CodeMirror built again, and
the whole transcript styled and laid out again. With 60-turn transcripts in a production build
every switch was one 400–650 ms long task (430–700 ms to the next frame). Every switch also
rendered the whole window again, because `App` watched the chat in front.

A chat was meant to open at its latest message, but some paths left it short of the bottom: a
scroll event that arrived after more output had grown under it read as the person scrolling up,
and let go of the bottom.

# What it does

## Kept chats

- Each pane keeps up to five chats mounted (`KEPT_CHATS_PER_PANE`), the one in front included,
  most recently shown first, whichever set they belong to; a sixth shown drops the least recent.
  A closed tab drops out. Terminals keep their xterm elsewhere already; other kinds mount as before.
- Every tab body takes the same place (`absolute inset-0`); a hidden one has
  `content-visibility: hidden` and `z-index: -1`. Its contents are not drawn, laid out, focused,
  found or read by assistive tech, but keep their layout and scroll position. `visibility` or
  `inert` would restyle every node of the transcript when it comes back (~60–75 ms each).
- The bodies are rendered in a fixed order (by tab id), so none moves in the DOM when another
  comes to the front.
- Focus does not stay in a body that goes hidden.
- A kept chat that is not in front is not being read: it is not marked seen and its host is not
  told it was seen until it comes to the front (`TabShownContext`).

## A chat starts at its latest message

- Whenever a chat becomes shown (opened, its tab or set brought back, restored after a restart)
  it scrolls to its bottom before the frame is painted, and follows from there.
- While it follows, new items, the turn starting, and anything that grows later (code blocks,
  images, a transcript that has just loaded) keep it at the bottom.
- It stops following as soon as the person moves up: a wheel or touchpad turn up, an up key
  (ArrowUp, PageUp, Home, Shift+Space), a press on the scrollbar, a finger pulling the content
  down (`letsGoOfBottom`). That is decided when the input arrives, not from the scroll event a
  frame later, by when output streaming in would already have set the position back to the bottom.
  A scroll that moved up lets go too (`stickAfterScroll`), however short, unless it is only content
  shrinking under a transcript held at the bottom.
- It follows again only when a move down reaches the bottom (within 4 px); any other scroll keeps
  what it had.
- A hidden chat is not followed (being shown takes it to the bottom anyway).

## Fewer renders per switch

- The window no longer renders again when the chat in front changes: the watch that leaves the
  pages beside the sidebar is its own component. The command palette reads the workspace in
  front only while it is open.

## Panes stay where they are

A split tree used to be drawn as nested boxes, so splitting a pane put it inside a new box and
closing one lifted its neighbour out of one: React mounted that pane again, with every chat it
kept. With a long-used app's data (300-turn chats, five kept per pane) one split took over a
minute of blocked window.

- Every pane of a tab layout is a sibling in one container, placed absolutely where the split tree
  says (`split-rects.ts`: a share of the area plus the 6 px seams), in a fixed order (by group id).
  Splitting, closing a pane or moving its seam changes only where the panes sit; no pane moves in
  the DOM or mounts again, so what it keeps stays, scroll positions included.
- A seam being dragged writes the panes' positions directly; the store hears the ratio once, on
  release.

## Long chats render only what is near the view

A transcript renders its rows in blocks of 25, and only the blocks within a screen of the view, with
those a selection spans and the one holding find's active match; the rest stand in as empty boxes of
their last measured height, so the scrollbar and positions are as they would be with every row there
([light-long-threads](light-long-threads.md), option B). A chat mounts with its last two blocks, where
it opens, and renders older blocks as the person scrolls up to them; changing the rendered blocks keeps
the block at the view's top where it was on screen. Find counts its matches in the rows and brings the
active one into view; the message rail jumps to a prompt that is not rendered by rendering it there.

## Measuring

`bun scripts/preview.ts start <slot> --profile --seed --heavy` runs a production build with
React's profiling build on a seed as large as a long-used app (ten projects, 82 threads, ten of
them 300–420 turns of code blocks, tool output and images); `bun scripts/perf-panes.ts <slot>` lays
out four panes with long chats of several projects, terminals and file tabs, and reports each
pane and tab operation (time to the next frame, long tasks, React commits, style recalcs and
layouts, what rendered or mounted) and the window at rest. `bun scripts/perf-trace.ts` says what
made the browser restyle during one action.

# Acceptance

- Production preview, four 60-turn chats in two sets of one pane: switching sets and tabs shows
  no long task and the next frame comes within about 60 ms; no chat or CodeMirror mounts.
- After every switch, reload, and late growth the chat in front is 0 px from its bottom; scrolled
  up, late growth leaves it where it is.
- Heavy seed, four panes: a split or a closed pane mounts no transcript row but those of a chat
  that moves to the new pane, and those only its last blocks in the operation itself; at rest the window
  does no style recalc frame by frame.
- `tests/split-rects.test.ts` covers where panes and seams go.
- `tests/switching-and-scroll.test.ts` covers which chats are kept and when a transcript follows.
- `tests/transcript-window.test.ts` covers which blocks a transcript renders and what find counts.

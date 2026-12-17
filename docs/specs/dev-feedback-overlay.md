---
type: Spec
title: Point at the UI instead of describing it - the dev feedback overlay
description: In the Vite dev server only, a floating toggle enters feedback mode, where the person pins elements and draws over the page with a comment each, and Send saves a screenshot with the marks, feedback.md and feedback.json to %TEMP%/zomfy-feedback/<timestamp>/ and sends a short summary with the folder path straight to the chat that started the preview, or copies it when no chat is known.
status: stable
x-zomfy-implementation: done
tags: [desktop, dev, agents, feedback]
generated: { by: "claude-code/opus-5.5", at: "2026-11-27T00:00:00Z" }
---

# Problem

When the person develops Zomfy with agents, they explain what is wrong on screen in words ("the
dot left of the second row is too low"). The agent guesses which element is meant and often guesses
wrong. Pointing at the element, or drawing on the page, says it at once; the agent then needs the
element's selector, its React component and source file:line, and a picture.

# Who it is for

The person (and agents) running the app from the Vite dev server: `bun run dev`, a debug build that
loads the dev server, or a preview (`scripts/preview.ts`). The installed app has the same overlay as
a developer tool behind a switch in Settings, without the dev-only parts (Send to a chat, components
and sources): [feedback becomes GitHub issues](feedback-to-issues.md).

# What it does

## The toggle

A small round button floats at the middle of the window's right edge, where no control of the app sits. Clicking it enters **feedback
mode**: a thin accent frame lines the viewport (the mode is on) and a toolbar opens from the
button, downwards. Clicking it again, or Escape with no comment open, leaves the mode; pins and drawings stay
until they are sent or cleared, so the person can use the app in between.

The toolbar holds icon buttons, each with a tooltip and an accessible name:

| Icon | Does |
|---|---|
| Pointer | **Select** (default tool): hover outlines the element under the pointer with its component name in a small tag; a click pins it |
| Pen | **Draw** freehand |
| Arrow | **Arrow** from press to release |
| Square | **Rectangle** from press to release |
| Trash | Clear all pins and drawings |
| Send | Send the bundle |

The active tool's button is filled. While a tool is active, the page under the overlay does not
receive clicks; the wheel still scrolls the scrollable area under the pointer.

**Ctrl+Shift+.** (Cmd+Shift+. on macOS, matched by key position) toggles the mode from anywhere,
also while a dialog or menu has the focus; no app keybinding uses it.

## Over dialogs, menus and popovers

The person often wants to point at an open dialog, dropdown menu, context menu, popover or the "+"
quick pick, so the overlay works on top of them and leaves them open:

- Its layers sit above every app layer (z-index near the maximum, in a root of its own at the end
  of `body`) with `pointer-events: auto`, since a Radix modal sets `pointer-events: none` on the
  body; it takes back `inert` or `aria-hidden` if a modal sets them on it.
- Pointer and focus events from the overlay stop at its root, so Radix's document listeners never
  see a click or focus "outside" the layer: the dialog or menu stays open and its focus trap does
  not pull the focus back, and typing in a comment box works while a dialog is open. Focus leaving
  a dialog for the overlay is kept from Radix by a capture listener on the window.
- The body's `pointer-events: none` is lifted for as long as the mode is on (the overlay's own layer
  takes every click), so elements inside the open layer (and around it) can be picked. It is not
  lifted for each hit test: the property is inherited, so every change of it restyles the whole page,
  and the tool hit-tests on every pointer move, key and 400 ms.
- Escape in feedback mode is taken on the window's capture phase, before Radix's listener on the
  document: it closes the comment or leaves the mode, never the dialog underneath.
- The screenshot is the page as it is on screen, the open layer included.

## Pins and drawings

- Each click in Select adds a numbered pin at the element's top-left corner and an outline around
  it; pins follow their element while the layout moves. Several elements can be pinned.
- Each finished stroke, arrow or rectangle gets the next number at its start (a rectangle: its
  top-left corner), so the arrow head stays visible.
- Pins and drawings share one numbering (1, 2, 3 ...) so the person can refer to them in chat.
- A new mark opens its comment box (a small text area beside the mark, focused). One box is open
  at a time; clicking a mark's number opens its box again. Enter (without Shift) or a click
  elsewhere closes it; the box's × removes the mark.

## Marks on several screens

The person often marks one screen, moves on (opens the "+" quick pick, closes it, opens Settings)
and marks the next before sending, so one screenshot at send time is not enough:

- **A shot per view.** When a mark is made, the overlay takes a screenshot of the viewport with that
  mark drawn. Marks made while the screen stays the same (one *view*) share one shot, retaken with
  each new mark so it holds them all; a different screen starts a new view. Two moments are one
  view when the URL and the open layers (dialogs, menus, listboxes, popovers) are the same and at
  least three quarters of a grid of points over the viewport hit the same elements.
- **Marks belong to their view.** A drawing shows only while its view is on screen; a pin only
  while its element can be seen: on the page, in the viewport, not hidden, and not covered by
  another screen (Settings keeps the thread view in the DOM under it). So no mark is ever drawn
  over a screen it was not made on.
- **A crop per pin.** Each pinned element gets a small image cut from its shot: its box and a 24 px
  margin, with the pin on it.
- A pin's module paths are read when it is made, so its `file:line` keeps its directory after the
  element leaves the page.

## How a shot is taken

The tool must never hold the window. Until 2026-12-17 a shot was drawn by modern-screenshot, which
copies every element of the document with its computed styles; those include every custom property
(some 1,750 of 2,230 per element, Monaco's and the theme's), about 95 KB an element, in one task no
timer or key can get into. A window with 3,500 elements stood still for 150 s at its first mark; one
with 39,000, as after a day's use, did not come back.

- **The Windows app: its web view pictures itself** (`CapturePreview`, through the app's own
  `capture_webview` command, for the window that asks, so a pop-out gets its own). It is the screen as
  painted, at the display's scale, and its cost does not grow with the page: 0.2 to 1 s, next to none
  of it on the page's thread.
- **A plain browser, the dev server and the other systems' apps: the page draws itself**, since a page
  has no such call. It copies only the elements that show, with the page's stylesheets once instead of
  styles per element, into an SVG image on a canvas (`ui/page-picture.ts`). The work runs in slices of
  20 ms; drawing the image at the end is one task of 0.2 to 0.5 s in the heaviest window measured.
  Another site's frames and images stay empty.
- **A time limit**: 2.5 s for the web view, 4 s for the page. A capture that fails or is late leaves its
  marks without a shot or crop; the bundle then says so by naming none. Escape works throughout.
- **The comment box does not wait.** It opens focused with the mark and takes what is typed from then
  on. For the web view's frame the toolbar, frame and comment box are made transparent, not hidden or
  removed, so the box keeps the focus and an input method its composition; they are back after 250 ms,
  as the web view takes the frame within some 80 ms and spends the rest on the PNG.
- **One at a time.** Marks made while a shot runs share the next one.
- A crop is cut at the shot's own scale (its width over the viewport's), whatever the display's scale
  or the app's zoom.

Considered: the DevTools protocol's `captureScreenshot` over the web view (the same picture through a
wider door), Windows.Graphics.Capture (the window as the desktop shows it, with what covers it, and a
border), `getDisplayMedia` (asks the person each time), and modern-screenshot with fewer properties
(still 3 ms an element and a 2 s task at the end).

`bun scripts/perf-feedback.ts` measures every moment of the tool in a heavy preview.

## Send

Send produces one bundle:

1. `screenshot-<n>.png`, one per view with marks, numbered in the order the views were first marked;
   `screenshot.png`, the overview: the screen at send time with only the marks that belong on it;
   and `element-<n>.png`, the crop of each pin (the toolbar and comment boxes are left out of all).
2. `feedback.json` and `feedback.md`: for each pin its number, comment, CSS selector, React
   component name and owner stack with source `file:line`, the element's text (trimmed), its
   bounding box, a few computed styles; for each drawing its number, kind, comment and coordinates
   (points for a stroke, start and end for an arrow, the box for a rectangle); and the page state:
   URL, document title, theme, viewport size and device pixel ratio, window role, the selected tabs
   (`[role=tab][aria-selected=true]`) and the focused element.

The overlay sends it to its window's daemon, one request per image and one for the rest
(`_harness/feedback/create`, `saveImage`, `save`), which writes it to
`<os temp>/zomfy-feedback/<timestamp>/` and answers with the folder. `feedback.md` lists the
screenshots with the marks each holds, and gives every mark its shot (and crop), noting the marks
also on the overview. Source paths are written relative to the repository root
(`apps/desktop/src/...`): the dev server tells the overlay where it serves from and where the
repository is, and the overlay rewrites the paths before sending. The summary is short Markdown: the folder path, then one line per mark
(number, component, `file:line`, comment).

## Delivery to the chat that asked

The summary goes where the person would have pasted it: into the chat whose agent started the
preview, in the person's own Zomfy (the daemon of `~/.zomfy`, not the preview's), as a prompt that
wakes the agent.

- **Who to report to.** Each agent the daemon starts (Claude, Codex, ACP) gets its chat's id as
  `ZOMFY_SESSION_ID` in its environment, so commands it runs see it. `scripts/preview.ts start`
  reads it (or `--report-to <session id>`, which wins) and the real daemon's connection file
  (`$ZOMFY_HOME/daemon.json`, default `~/.zomfy/daemon.json`, read before the preview points
  `ZOMFY_HOME` at its own home), and passes both to the dev server and the preview's daemon as
  `ZOMFY_FEEDBACK_REPORT_TO` and `ZOMFY_FEEDBACK_DAEMON`. The dev server gives the overlay the chat
  (`ZOMFY_FEEDBACK_REPORT_TO`, else its own `ZOMFY_SESSION_ID`, so `bun run dev` started by an agent
  finds its chat), and Send asks the window's daemon to deliver the summary there
  (`_harness/feedback/send`); that daemon reaches the chat on the daemon `ZOMFY_FEEDBACK_DAEMON` names,
  else on itself.
- **How.** After writing the bundle, the daemon connects to the target daemon's WebSocket with the
  token from the file (read at each send, so a restarted daemon is found), lists the sessions, and
  sends the summary with `session/prompt`. It does not wait for the turn: once the daemon echoes the
  prompt, or after a few seconds, it disconnects. It never answers approvals; the person's windows
  do.
- **A busy chat.** A prompt sent while a turn runs would stop that turn, so the summary waits: while
  the chat is working or waits on the person, the daemon checks again every few seconds (a short
  connection each time, so it never holds an approval) and sends it once the chat is idle, for up to
  30 minutes. Then it gives up and logs that; the bundle stays on disk.
- **No target.** With no session id or no connection file, the session unknown to that daemon, or the
  daemon unreachable, the summary goes to the clipboard as before, to paste.
- **What the person sees.** Confirmation is visual: the Send button turns into a green check for a
  moment and the marks clear. Beside the toolbar a small toast holds the target chat's title with an
  arrow icon when it was sent, a clock icon when it waits for the chat to finish, or a clipboard
  icon when it was copied instead. A failed send keeps the marks, turns the button red and shows the
  error message beside the toolbar.

## Production

The overlay is a feature of the app, `src/features/feedback/`, whose UI loads on demand from one
place (`model/overlay-loader.ts`, [decision](../decisions/feedback-tool-on-demand.md)): in the dev
server always, in a production build only once Settings › General › Developer tools is on. It is
styled by its own plain CSS file loaded with it (`src/features/feedback/ui/` is excluded from
Tailwind's sources, so no utility class of it reaches the app's CSS). A production build leaves out
what it cannot know: Send (no chat asked), and each pin's component, owner stack and `file:line`; a
pin keeps its selector, text, box and styles. The bundle and its delivery are the daemon's
(`contexts/feedback/`).

# Libraries

Researched: agentation, react-grab, stagewise toolbar, code-inspector-plugin / react-dev-inspector,
click-to-component, html-to-image and modern-screenshot, perfect-freehand.

- **react-grab (`react-grab/primitives`)** for hit testing, the selector, the component name, the
  owner stack with source file:line and the computed styles. Vite's dev source maps name a source
  by its file name alone, so react-grab's frames say `ChatList.tsx`; the overlay takes the module's
  path from the same frame in React's `_debugStack` and the dev server writes it relative to the
  repository. React 19 dropped `_debugSource`;
  react-grab reads `_debugStack` through bippy and maps it back through Vite's source maps, so it
  needs no compile-time transform. code-inspector-plugin / react-dev-inspector would add a
  `data-*` attribute to every DOM element through a JSX transform; with `@vitejs/plugin-react` 6
  (no Babel) that is a second transform for one source location, where react-grab gives the whole
  component stack.
- **No library for the capture**: modern-screenshot, used at first, froze heavy windows (*How a shot is
  taken*).
- **perfect-freehand** for the pen stroke's outline.
- **Not agentation**: it is the closest tool (click to annotate, Markdown output) but ships its own
  toolbar and design, has no drawing and no screenshot, and sends to its own MCP server rather than
  writing files an agent reads. **Not stagewise**: it is an agent-in-the-browser product with its
  own CLI and agent connection, more than this needs.

The overlay's UI (toggle, toolbar, pins, drawing layer, comment boxes) is Zomfy's own, built with
the app's tokens so it follows light and dark.

# Not in scope

- Choosing the target chat in the overlay; it is the chat that started the preview.
- Editing or moving a mark after it is made (remove it and make it again).
- Pop-out windows other than the one the overlay runs in; each window has its own overlay.

# Acceptance

- In a preview, two pins and an arrow, each with a comment, then Send, write a folder under
  `%TEMP%/zomfy-feedback/` whose `screenshot.png` shows the two pins and the arrow, and whose
  `feedback.md` names each pinned element's component and `apps/desktop/src/...:line`.
- The summary on the clipboard holds the folder path and the three comments, when the preview has no
  chat to report to.
- Against a fake daemon (a test), Send with a target prompts that session with the summary at once
  when it is idle, and only after it turns idle when it is working; an unknown session or an
  unreachable daemon falls back to the clipboard.
- In the person's Zomfy, a preview started from a throwaway chat delivers the summary into that chat
  as a prompt.
- The overlay looks right in light and dark.
- In a preview with four panes of long chats (39,000 elements), a click's comment box shows the first
  character typed within about a second, with a dialog open as well, and keeps the focus and an input
  method's composition while the shot is taken; with a web view that never answers, the mark stays
  without its shot and Escape leaves the mode.
- `bun run build` in `apps/desktop` puts the overlay and its libraries (`react-grab`,
  `perfect-freehand`, the `zf-` classes) in chunks of their own, which the app's
  start-up code does not load.

# Checking the UI yourself

A change you can see on screen is done when you have looked at it, not when the tests pass. This is
how an agent (or a person) does that without touching anyone's real Zomfy.

## A preview: a private copy of the app

```sh
cd apps/desktop
bun scripts/preview.ts start <slot 1-9>   # prints its ports, then keeps running
bun scripts/preview.ts stop <slot>        # always stop it when you are done
```

A preview is the UI in headless Edge with its own daemon, state folder (`%TEMP%/zomfy-preview-<slot>`
or the OS temp dir) and a playground repository, so it never reads or writes the real
`~/.zomfy`, `~/zomfy` or another preview. Ports: daemon `7900+slot`, Vite `1430+slot`, DevTools
(CDP) `9300+slot`. Pick a slot nobody else is using; several agents can run side by side. `stop` (and
the next `start` on the slot) ends everything the slot runs, its headless browser included (found by
the slot's own profile folder, so another slot and your own Edge are left alone).

To try things by hand with realistic data, `bun scripts/preview.ts start <slot> --seed` first fills the preview's own home with four projects and a quick-thread group in mixed turn-taking states;
then `bun scripts/seed-preview.ts <slot> --live` shows the seeded "needs your answer" and "working" threads (only a live agent can be those) until the page reloads.

`--twin` adds a second daemon whose home starts with a copy of the first's `host.json`, so two
hosts report one id (docs/specs/shared-host-identity.md); the window reaches it by connecting the
SSH host `preview-twin` in Settings › Hosts.

Not in a preview: WSL hosts and what only the Tauri shell does (native file dialogs, "Open in",
the window frame). Never use `tauri dev` to check a change; it shares the real app's state.

One thing in a preview does reach the real home: Zomfy Relay's setup clones into `~/zomfy/zomfy` whatever
the Projects folder is, so leave that button alone.

## Driving it

`scripts/cdp.ts` talks to a preview (or a debug build) over the DevTools protocol:

```sh
export HARNESS_CDP_PORT=9308              # 9300 + your slot (here slot 8)
bun scripts/cdp.ts screenshot out.png [WxH]
bun scripts/cdp.ts eval "<js expression>"
bun scripts/cdp.ts click "<css selector>"
bun scripts/cdp.ts type "<css selector>" "<text>"
bun scripts/cdp.ts key "Ctrl+S"
bun scripts/cdp.ts drag x1 y1 x2 y2
bun scripts/cdp.ts logs [ms]             # reload and print console output and exceptions
```

The full list is at the top of `scripts/cdp.ts`. In `eval`, the app's stores can be imported through
the module URLs Vite serves (`performance.getEntriesByType('resource')` lists them), which lets you
put the UI into a state that is hard to reach by clicking (a waiting chat, a long transcript).

## Pointing at the UI: the feedback overlay

In the dev server (`bun run dev`, a debug build or a preview) a round button sits at the middle of
the window's right edge; in a production build the tool is there once Settings › General › Developer
tools is on, toggled by the button beside the Settings gear. Click it (or press Ctrl+Shift+., which also
works with a dialog or menu open; the overlay leaves those open), then click elements to pin them
(each gets a number and a comment box), or pick the pen, arrow or rectangle and draw; Send saves a
bundle and sends a short summary with its path into the chat whose agent started the preview, in the
person's own Zomfy (`ZOMFY_SESSION_ID`, or `--report-to <session id>`), once that chat is idle; with
no chat to report to, it copies the summary to paste.

The window's daemon saves and sends the bundle. Bundles go to `%TEMP%/zomfy-feedback/<timestamp>/` (the OS temp dir elsewhere, or
`ZOMFY_FEEDBACK_DIR`): `screenshot-<n>.png` for each screen that was marked (taken as its marks
were made, with them drawn), `screenshot.png` as it was at send time, `element-<n>.png` cropped
around each pinned element, `feedback.md` (each mark's comment, shot, selector, component and
`apps/desktop/src/...:line`, the page's state) and `feedback.json`. An agent given the path reads
`feedback.md` and looks at the screenshots it names; a capture that failed or took too long leaves its
marks without one. The spec
is [docs/specs/dev-feedback-overlay.md](../../docs/specs/dev-feedback-overlay.md).

## What to check

- Look at every screenshot you take: alignment, spacing, truncation, overflow, and both light and
  dark themes when colours changed.
- Check the states around the change too: empty, loading, error, one item and many.
- For startup, record it: `bun scripts/preview.ts start <slot> --prod` (a production build), then
  `bun scripts/record-startup.ts record <out-dir>` and `compare <before> <after>`; the steps are in
  [docs/specs/calm-startup.md](../../docs/specs/calm-startup.md).
- For speed, measure rather than guess: a `PerformanceObserver` for `longtask` entries in `eval`,
  timed before and after the change. For panes and tabs under a long-used app's load:
  `bun scripts/preview.ts start <slot> --profile --seed --heavy`, then `bun scripts/perf-panes.ts
  <slot> [out.json]` (and `bun scripts/perf-trace.ts <slot> "<js>"` for what restyled). For feedback
  mode, `bun scripts/perf-feedback.ts <slot> --layout`, then without `--layout` to measure. The heavy
  seed takes a few GB in the browser: run one such preview at a time.
- For terminals (`TerminalView.tsx`, `components/terminal/`, an xterm upgrade, the app's base text
  styles, which xterm's measuring inherits): `bun scripts/check-terminal-selection.ts <slot>
  <folder id>` drags over text with real mouse events and compares the selection, the highlight and
  the glyphs with the cells.
- Say in your report what you looked at and what you could not (for example a second host).

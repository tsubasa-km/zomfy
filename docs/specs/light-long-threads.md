---
type: Spec
title: Long threads stay light
description: "Draft: what a 1000-turn thread costs today, measured, and the options for keeping long threads light (fix the measured waste, render only the rows near the view, load only the tail from the daemon, or fold old turns), with a recommendation."
status: draft
x-zomfy-implementation: planned
tags: [desktop, chat, performance, transcript]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
---

# Problem

The person finds that long threads make the app heavy and asks for a way to keep it light. The
transcript has no windowing: every row of a thread is rendered once its tab has been shown
([fast-switching](fast-switching-and-chat-bottom.md) mounts a long chat from its end, then adds the
older rows above while the window is idle, until all of them are there), and each pane keeps up to
five such chats mounted.

# What it costs today (measured 2026-12-05)

A seeded preview (production build with React's profiling build, `preview.ts --profile`) with one
1000-turn thread (5.9 MB on disk, 6338 updates: prompts, thoughts, 1 or 3 tool calls with output, a
reply with code and sometimes a table) and one 60-turn thread of the same shape
(`bun scripts/seed-long-thread.ts <home> <turns>`). Data-path numbers without a browser come from
`bun scripts/bench/long-thread.ts`.

## The data path is not where the time goes

| Turns | File | Daemon: parse | Daemon: serialize reply | Window: parse reply | Window: write to store | Window: group rows |
|---|---|---|---|---|---|---|
| 60 | 0.35 MB | 3.6 ms | 0.4 ms | 0.7 ms | 3.7 ms | 3.3 ms |
| 500 | 2.9 MB | 9.4 ms | 2.9 ms | 2.8 ms | 24.7 ms | 2.9 ms |
| 1000 | 5.9 MB | 11–16 ms | 5–6 ms | 4–6 ms | 75–95 ms | 5–6 ms |
| 2000 | 11.8 MB | 18 ms | 9 ms | 8 ms | 273 ms | 11 ms |

Reading, sending and parsing the whole transcript costs about 30 ms at 1000 turns. Writing it into the
transcript store grows with the square of its length, because each of the 6338 updates copies the
whole item list, and **one replay notifies the transcript store's subscribers 6339 times** instead of
once: since the threads' stores left session-store (refactor step L18), the replay's `batchUpdates`
no longer batches the transcript store.

## The screen is

| | 60 turns | 1000 turns |
|---|---|---|
| Click to the last message shown | ~285 ms | ~615 ms, one long task of ~490 ms |
| Older rows added in the background until done | < 0.4 s | ~17 s |
| DOM nodes in the transcript | 10,480 | 174,201 |
| JS heap with the thread open | ~42 MB | ~290 MB (530 MB while a kept 1000-turn chat was still mounting) |
| Scrolling up, 120 frames: median / p95 frame, frames over 33 ms | 17 / 18 ms, 0 | 52 / 76 ms, 68 |
| Jump to the top | 33 ms | 1,390 ms (one 1.3 s task) |
| Typing in the composer, key to frame | — | median 23–33 ms, no long task, also while rows mount |
| Switching between the two kept chats | ~80–100 ms | ~80–100 ms |

Where the time goes (CPU profiles):

- **Opening**: the ~490 ms task is mostly selectors that scan the whole transcript on every one of
  the 6339 store notifications: `usePendingApproval` (`thread-approval.ts`) and the inbox's
  `pendingApprovals` together ~300 ms, the store's list copies most of the rest.
- **Scrolling**: on every scroll event the message rail (`readActiveId`) queries all 1000 user rows
  and reads their positions, and `stickAfterScroll` reads `clientHeight`; on a 174k-node DOM each of
  these forces a layout. The rail also renders its 1000 ticks again.
- **Size**: the DOM and the heap grow with the thread and stay, times up to five kept chats per pane.

Typing and switching kept chats are not affected.

# Options

## A. Fix the measured waste (no change to what the person sees)

- A replay writes its transcript in one store update: the updates are folded into a local list and
  written once, so subscribers hear of it once.
- The message rail knows which message is in view without querying every row on each scroll (row
  offsets measured once per layout change, or an IntersectionObserver on the user rows), and its
  ticks render again only when the active one changes.
- Scroll handlers read layout at most once per frame.

Costs: small, local changes; no protocol change. Fixes: opening drops toward the 60-turn time (the
store write becomes linear, ~0.6 s → est. ~0.2 s at 1000 turns), most scroll jank. Does not fix: the
174k-node DOM, ~290 MB heap, 17 s of background mounting, the jump to the top. The person sees the
same app, smoother.

## B. Render only the rows near the view (windowing)

The transcript renders the rows in and around the viewport (a few screens above and below), with the
height of the others kept from when they were last measured (estimated before that) so the
scrollbar and scroll position stay true.

- Opening, following the latest output and "jump to latest" work as today: the window sits at the
  bottom. Scrolling up renders older rows as they come near; scroll anchoring keeps the view still
  when a row's real height replaces its estimate.
- Find searches the thread's items (the model), not the DOM: it lists the matches, scrolls to the
  row of the active one, and paints it once rendered (CSS highlights, as today).
- The message rail takes its ticks and the active message from the model and the scroll position,
  not from rendered rows.
- Selecting text works across rendered rows; a selection that runs into rows scrolled far out of the
  window would be cut where rendering stops, unless the rows a selection spans stay rendered while it
  lasts (open question 2).
- The browser's own Ctrl+F does not see rows out of the window (the app's find does).
- Kept chats keep only their window rendered, so five kept long chats cost about five short ones.

Costs: the largest change on the window side: `NativeChatTranscriptRows`, the follow-the-bottom logic
of [fast-switching](fast-switching-and-chat-bottom.md) (to be kept exactly), find and the rail
rewritten over the model, rows of very different heights (code blocks, images, tables) measured.
No protocol or daemon change. Fixes: DOM and heap stay about the size of a short thread whatever the
length; no background mounting; smooth scrolling; the jump to the top costs one window. The person
sees no new control; the scrollbar is the same.

## C. Load only the tail from the daemon (paging)

`session/load` returns the last N turns and a cursor; older turns come on request as the person scrolls
up. A protocol addition in `packages/protocol`, the daemon reading a transcript file from its end, and
a transcript store that knows it holds only part of a thread.

Costs: protocol, daemon and window changes, plus everything that reads the whole transcript today
(pending approvals asked before the window opened, rewind and fork by message, the rail, find, "how
the last turn ended") must work on a partial one or ask for more. Fixes: the wire and parse time (~30
ms at 1000 turns, measured above) and the transcript's items in memory. Alone it does not keep the
DOM small once the person scrolls up. The person sees a short pause while older turns load at the top.

## D. Fold old turns

Only the last N turns are rendered; above them one quiet row ("Earlier turns") opens the next N.
Costs: small. Fixes: DOM, heap and scrolling as long as the person stays near the end; scrolling back
through history expands it and is heavy again. The person sees a control they have to press to read
back, and find and the rail must decide whether folded turns count.

# Recommendation

**A now, then B.** A removes waste the measurements found (two of them regressions of scale, not of
behaviour) at little cost and makes every thread faster. B is what keeps a long thread light by
construction: what the window holds stops depending on the thread's length, with no new control for the
person. C is not where the cost is today (the whole data path is ~30 ms at 1000 turns once A lands); it
becomes worth it only for transcripts several times larger, and can come after B, which it does not
replace. D trades the person's ease of reading back for a smaller DOM, which B gives without the trade.

Architecture: A and B are window-side. The transcript's shape stays in `features/threads/model`
(transcript-store, selectors); a selector that finds matches over items for find lives there too;
windowing is view state in `features/threads/ui` (or the native-chat components it moves into), not a
store. C, if ever, adds its protocol messages in their own commit, the request in
`features/threads/api`, and the partial-transcript state in `features/threads/model`.

# Acceptance (for A and B)

Measured with `bun scripts/seed-long-thread.ts` (1000 turns) on a `--profile` preview:

- A: one store notification per replay; opening the 1000-turn thread shows its last message within
  300 ms with no task over 200 ms; scrolling it shows median frames under 20 ms.
- B: the transcript holds under 10,000 DOM nodes whatever the thread's length; the JS heap with the
  1000-turn thread open stays within 1.5x of the 60-turn one; scrolling up through the whole thread
  shows no frame over 50 ms; the jump to the top under 100 ms; every check of
  [fast-switching](fast-switching-and-chat-bottom.md) still passes (opens at the bottom, follows,
  lets go on a move up); find reaches a match in the first turn and paints it.
- Both: typing and switching kept chats stay as measured above.

# Open questions

1. A and B, in that order, as recommended?
2. B: should a selection that reaches rows outside the window keep them rendered while it lasts
   (more work), or may it stop at the window's edge (the app has no "copy whole thread" today)?
3. How large do threads get in practice? If some reach many thousands of turns, C moves up after B.

---
type: Spec
title: Long threads stay light
description: "What long threads cost, measured at 1000 turns and at the size of the person's longest real thread, the waste fixed first (option A, on its own branch), and the options for keeping long threads light (render only the rows near the view, load only the tail from the daemon, or fold old turns), with a recommendation."
status: stable
x-zomfy-implementation: in-progress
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

## Real threads are larger than the seed

The person's own data (`~/.zomfy/sessions`, 285 threads, 2026-12-05): the longest thread is 45.7 MB
with 48,083 updates (about 900 prompts); the next are 18 MB (29,499 updates), 14 MB and 13 MB. A real
turn holds many more updates than the seed's (about 53 per prompt against 6.3), so the longest real
thread has about as many prompts as the 1000-turn seed (the message rail's ticks) and about as many
updates and items as a 7600-turn seed (`seed-long-thread.ts <home> 7600`: 44.7 MB, 48,138 updates,
35,470 items), which is the "real size" below.

## The data path is not where the time goes

| Turns | File | Daemon: parse | Daemon: serialize reply | Window: parse reply | Window: write to store | Window: group rows |
|---|---|---|---|---|---|---|
| 60 | 0.35 MB | 3.6 ms | 0.4 ms | 0.7 ms | 3.7 ms | 3.3 ms |
| 500 | 2.9 MB | 9.4 ms | 2.9 ms | 2.8 ms | 24.7 ms | 2.9 ms |
| 1000 | 5.9 MB | 11–16 ms | 5–6 ms | 4–6 ms | 75–95 ms | 5–6 ms |
| 2000 | 11.8 MB | 18 ms | 9 ms | 8 ms | 273 ms | 11 ms |
| 7600 (real size) | 44.7 MB | 59–116 ms | 40–79 ms | 29–75 ms | **7,825 ms** | 35–53 ms |

After option A (below) the store write is 3–6 ms at 1000 turns and 14–25 ms at real size. A loaded
transcript keeps 7.4 MB of the window's heap at 1000 turns and 52 MB at real size (`transcriptMB`).

Reading, serializing and parsing the whole transcript costs about 30 ms at 1000 turns and 0.13–0.27 s
at real size, plus carrying 45 MB from the daemon to the window (one local socket message; over an SSH
host's link it is that much network on every open). Writing it into the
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

## After option A (`fix/one-write-per-transcript-load`)

Same preview, same seed, the same steps on `development` and on the fix (median of three opens after a
reload and a 3 s settle; scrolling after the background mounting finished):

| 1000 turns | Before | After |
|---|---|---|
| Click to the last message shown | 630–775 ms (median 667), one long task of 526–594 ms | 316–376 ms (median 341), one long task of ~250 ms |
| Store notifications per load | 6,339 | 1 |
| Scrolling up, 120 frames: median / p95 frame, frames over 33 ms | 49–68 / 103–186 ms, 73–85 | 19–20 / 41–47 ms, 13–14 |
| Jump to the top | 87–2,246 ms | 31–147 ms |

At real size the fix opens the thread with its last message shown in 1.46 s (one long task of ~1.0 s,
heap 324 MB right after opening, before the older rows mount). Before it, the 48,138 store writes
alone take 7.8 s without a screen, each followed by every subscriber scanning up to 35k items; that run
was not repeated in a preview. The DOM, the heap and the background mounting are unchanged by A.

## After option B (`feat/light-long-threads`)

Same preview and steps. "Before" is `development` with A (the "After" column above); the real-shaped
thread is `seed-long-thread.ts <home> 900 25` (900 prompts with 25 tool calls each, 47,702 updates,
like the person's longest thread), which before B was not run in a preview (all of it mounted would
take gigabytes):

| | 1000 turns before | 1000 turns after | Real-shaped after |
|---|---|---|---|
| Click to the last message shown | 316–376 ms (median 341), task ~250 ms | 180–255 ms (median 224), task 95–139 ms | 1.39 s, task 290–384 ms |
| DOM nodes in the transcript | 174,201 (after ~17 s of mounting) | 1,094 (2,317 at the top) | 1,060 (2,249 at the top) |
| JS heap with the thread open | ~266–273 MB | 41–52 MB (60 turns: 40–41 MB) | ~200–237 MB |
| Scrolling up, 120 frames: median / p95, frames over 33 ms | 19–20 / 41–47 ms, 13–14 | 16–17 / 19–36 ms, 0–6 | 17 / 23–64 ms, 4–11 |
| Jump to the top | 31–147 ms | 33–132 ms | 70–76 ms |
| Switching between kept chats | ~80–100 ms | 26–37 ms | 29–33 ms |
| Typing, key to frame | 2 frames | 2 frames, no long task | 2 frames, no long task |

Of the real-shaped thread's 1.39 s to open, the window's own task is ~0.3 s; the rest is the daemon
reading 45 MB and carrying it over the socket, which is C's part. Its heap is mostly the transcript
data itself (52 MB) and the reply's text while it is parsed.

A seed with 7,600 prompts (`7600`) scrolls with 40–120 ms frames: the message rail's 7,600 ticks over
the transcript cost the browser that much per frame (17 ms with the rail hidden). Real threads have
far fewer prompts (about 900 at most in the person's data, which scrolls at 17 ms); a rail that
draws only the ticks in its own view would be the fix if threads ever hold thousands of prompts.

# Options

## A. Fix the measured waste (no change to what the person sees)

- A replay writes its transcript in one store update: the updates are folded into a local list and
  written once, so subscribers hear of it once.
- The message rail knows which message is in view without querying every row on each scroll (row
  offsets measured once per layout change, or an IntersectionObserver on the user rows), and its
  ticks render again only when the active one changes.
- Scroll handlers read layout at most once per frame.

Costs: small, local changes; no protocol change. Done on `fix/one-write-per-transcript-load`: a load is
one write and one notification (a fold over a list it owns, tool calls indexed), and the rail looks
its rows up again only when the transcript's children change, finds the active one by a binary search
and redraws only the ticks whose state changed. Fixes: measured above (opening halved, scrolling at
about the 60-turn frame time). Does not fix: the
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
- Selecting text works across rows: the rows a selection spans stay rendered while it lasts, however
  far it reaches, so a selection is never cut (decision 2).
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
the last turn ended") must work on a partial one or ask for more. Fixes, at real size: 0.13–0.27 s of
parsing and serializing, 45 MB carried per open (which matters most over an SSH host's link), and up to
52 MB of transcript in the window's heap. Alone it does not keep the DOM small once the person scrolls
up. The person sees a short pause while older turns load at the top.

## D. Fold old turns

Only the last N turns are rendered; above them one quiet row ("Earlier turns") opens the next N.
Costs: small. Fixes: DOM, heap and scrolling as long as the person stays near the end; scrolling back
through history expands it and is heavy again. The person sees a control they have to press to read
back, and find and the rail must decide whether folded turns count.

# Recommendation

**A (done on its branch), then B, and C after B for remote hosts.** A removed waste the measurements
found (regressions of scale, not of behaviour): at real size it turns a load from many seconds into
one write. B is what keeps a long thread light by construction: what the window holds stops depending
on the thread's length (today ~290 MB of heap and 174k DOM nodes at 1000 turns, against 7–52 MB for the
transcript data itself), with no new control for the person. C saves 0.13–0.27 s and ~50 MB at real
size, small next to B locally, but it carries 45 MB on every open of the longest thread, which over an
SSH host's link is the slowest part: worth doing after B, which it does not replace. D trades the
person's ease of reading back for a smaller DOM, which B gives without the trade.

Architecture: A and B are window-side. The transcript's shape stays in `features/threads/model`
(transcript-store, selectors). B adds no store: which blocks render is view state of the native-chat
components (`transcript-window.ts`, `use-transcript-window.ts`), and find matches over the rows built
from the items (`TranscriptRowModel`, what each row shows), not over the DOM. C, if ever, adds its protocol messages in their own commit, the request in
`features/threads/api`, and the partial-transcript state in `features/threads/model`.

# Acceptance (for A and B)

Measured with `bun scripts/seed-long-thread.ts` (1000 turns) on a `--profile` preview:

- A: one store notification per replay (met); scrolling the 1000-turn thread shows median frames
  under 20 ms (met: 19–20 ms); opening it shows its last message within 300 ms with no task over 200 ms
  (not yet: 341 ms, one ~250 ms task, spent on the first rows' markdown and code highlighting and on
  mounting the rail's tick per prompt; B's first window and a lighter rail are where the rest goes).
- B: the transcript holds under 10,000 DOM nodes whatever the thread's length (met: 1,060–2,317); the
  JS heap with the 1000-turn thread open stays within 1.5x of the 60-turn one (met: 41–52 MB against
  40–41 MB); scrolling up through the whole thread shows no frame over 50 ms (nearly: median 16–17 ms,
  p95 19–36 ms, a few frames up to ~100 ms where new blocks render); the jump to the top under 100 ms
  (mostly: 33–132 ms); every check of [fast-switching](fast-switching-and-chat-bottom.md) still passes
  (opens at the bottom, follows, lets go on a move up); find reaches a match in the first turn and paints
  it (met, in the middle of the view); a selection reaching rows far out of the view keeps them (met: a
  selection from the end kept its 885 characters after a jump to the top).
- Both: typing and switching kept chats stay as measured above.

# Decisions

Agreed by the person on 2026-12-05:

1. **A, then B.** A is done (merged into `development`); B is built next.
2. **B keeps a selection whole**: a selection that extends beyond the rendered window keeps the rows it
   spans rendered while it lasts, so a selection is never cut. No new buttons; the scrollbar is as
   today.
3. **C after B**, worth it for remote hosts (45 MB carried per open of the longest thread over an SSH
   host's link). Threads reach 45.7 MB / 48,083 updates in the person's real data.

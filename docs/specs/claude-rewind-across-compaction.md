---
type: Spec
title: Rewinding a Claude thread across a compaction
description: Rewind and Fork from here find the chosen prompt in Claude's whole session file, compactions included, and fork from just before it, so a point before a compaction gives back the conversation Claude had then; later rewinds keep finding their prompts by id.
status: stable
x-zomfy-implementation: in-progress
tags: [daemon, threads, claude, rewind, fork]
generated: { by: "claude-code/opus-5.5", at: "2026-12-10T05:48:39Z" }
---

# Problem

Rewinding a Claude thread to a prompt sent before Claude compacted the conversation (auto-compact or
`/compact`) failed with "Couldn't rewind this thread: This message is no longer in Claude's
transcript", although Zomfy's own transcript still shows the prompt and Claude's session file
(`<config>/projects/<folder>/<session>.jsonl`) still holds it. `Fork from here` on such a prompt
failed the same way.

Found on real session files (2 to 6 compactions each), without reading their contents:

- Zomfy looked for the prompt with the Agent SDK's `getSessionMessages`, which returns the current
  chain only. A `compact_boundary` line has no `parentUuid` (only a `logicalParentUuid`), so the
  chain starts at the last compaction's summary: every prompt before it was missing, and no prompt
  after it was.
- `forkSession` gives every copied line a new uuid (the old one is kept in `forkedFrom.messageUuid`),
  but a rewind kept Zomfy's transcript with the old ids. After one rewind, no remaining prompt was
  found by id, and every later rewind or fork fell back to counting prompts.
- That count included lines that are not the person's prompts: the compaction summary, `isMeta`
  lines and `[Request interrupted by user]` markers. It could pick the wrong prompt without an error.

Decided by the person on 2026-12-10: rewind to a point before a compaction by forking from Claude's
file (plan A of the investigation), not by marking such points as not rewindable.

# Behaviour

## Finding the prompt

Rewind and `Fork from here` read Claude's session file for the thread's Claude conversation, in the
Claude adapter (`packages/daemon`), and look for the prompt in the **whole conversation**: from the
newest message back through its parents and, at each `compact_boundary`, on through its
`logicalParentUuid` into the part before the compaction. Branches the conversation left (an earlier
rewind inside Claude Code) are not part of it.

The prompt is found by its uuid, which Zomfy gives Claude for every prompt it sends.

## Forking from just before it

The fork ends at the prompt's nearest earlier message: its parent, skipping lines that are not
messages. A prompt with no earlier message opened the conversation, and the rewind starts a new
Claude conversation, as before.

The SDK's `forkSession` accepts a message before a compaction. The fork's conversation is the one
Claude had at that point:

- before the first compaction: the conversation from its start;
- after an earlier compaction: that compaction's summary and every message since, up to the point.

Its size is the context Claude had then, which is always below the size at which the next compaction
fired (in the files checked, about 190k to 510k tokens). Resuming it the first time writes that
context to the prompt cache again, and the conversation can compact again sooner than a short one.
Nothing in the UI changes for this: the rewind looks as it did after a compaction as before one.

## Ids after a rewind

After a rewind, the prompts Zomfy keeps in the thread take the fork's new uuids, read from the fork's
`forkedFrom` lines, so the next rewind or fork finds them by id. Prompts that went to other agents
keep theirs.

## Counting prompts, for old threads only

A prompt whose id is not in Claude's file (a thread rewound before this change) is found by its place
among the Claude prompts before it. The count reads the file's markers and leaves out compaction
summaries (`isCompactSummary`), `isMeta` lines and interrupt markers, so it counts what Zomfy showed
as the person's prompts.

## A forked thread shows the whole conversation

Zomfy rebuilds a thread from Claude's file when it forks one and when it imports a conversation. It
reads the whole conversation as above: every part before a compaction is shown, with the compaction
marker the live chat shows at each `compact_boundary` instead of the summary Claude was handed, and
the tool results Claude recorded beside the chain (parallel tool calls) are matched to their calls.

# Not in scope

- Codex threads ([fork a Codex thread](codex-thread-fork.md)) and other agents.
- Marking prompts as not rewindable; every prompt Claude was sent can be rewound to.
- Shrinking the context a rewind brings back.

# Acceptance

- `bun test` in `packages/daemon`, on small synthetic session files in a temp `CLAUDE_CONFIG_DIR`:
  - a conversation with a `compact_boundary`: rewinding to a prompt before it forks up to the
    message before that prompt, and the fork's conversation holds the earlier prompts and no summary;
    rewinding to the first prompt after the compaction keeps the summary;
  - a rewind followed by a second rewind: the kept prompts carry the fork's uuids and the second
    rewind finds its prompt by id;
  - a thread whose ids are not in the file, with `isMeta` and interrupt lines and a summary: the
    count picks the right prompt;
  - `Fork from here` on a prompt before a compaction, and a forked or imported compacted conversation
    showing every part with a compaction marker and its parallel tool results.
- A preview with a seeded compacted Claude conversation rewinds to a prompt before the compaction
  without an error, without a real API call.

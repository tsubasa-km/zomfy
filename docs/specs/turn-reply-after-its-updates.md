---
type: Spec
title: A turn's reply comes after the turn's last update
description: The daemon answers session/prompt only once every session/update the turn emitted has been recorded and sent, so no client hears a turn has ended before its last chunk.
status: draft
x-zomfy-implementation: in-progress
tags: [daemon, protocol, transcript, chat]
generated: { by: "claude-code/opus-5.5", at: "2026-12-04T00:00:00Z" }
---

# Problem

The daemon records each update of a chat (the agent's chunks, tool calls, notices) in the chat's
transcript on disk and only then sends it to the connected clients, numbered with `harness/seq`. The
answer to `session/prompt` went out as soon as the agent ended its turn, without waiting for that.
When the disk was slow (a busy machine, a parallel test run), the answer overtook the turn's last
`agent_message_chunk`: a client heard the turn had ended and then still received a piece of its
reply. The daemon's protocol-stream baseline caught it in CI
([test suite audit](../research/test-suite-audit.md), "Parallel run").

# What it does

- Every `session/update` the daemon emits for a chat during a turn reaches every client before the
  answer to that turn's `session/prompt`. The same holds for the turn's own notices (Stopped, a
  failure) and for a prompt that throws: its error answer comes after them.
- Only updates emitted before the turn ends are waited for; an update emitted later (a title
  summary, the next turn) does not hold the answer back.
- The order inside a chat's updates is unchanged: they are recorded and sent in the order emitted.

# How we know

- `turn-reply-order.test.ts`: a transcript write held back until after the agent has answered; the
  reply reaches the client only after the held update. It fails without the change.
- The protocol-stream baseline (`protocol-stream.scenario.ts`) pinned the old order: on a normal disk
  the reply went out while the last chunk was still being written, so its `stream` part has each
  `session/prompt` reply before the turn's last `agent_message_chunk` (a busy disk flipped it, which
  is how the race was found). With this change the seven prompt replies of the prompt, permission,
  title and move scenarios move after that chunk; `order` and `broadcasts` do not change. The
  snapshot is updated in this change's commit, as [the baseline](../refactor/baseline.md) asks for a
  behaviour change with its own spec, once the person has agreed to it.

# Out of scope

- Broadcasts of state (`_harness/sessions/changed` and the like) are snapshots, not part of a turn's
  stream; their place against the agent's chunks stays as it is.

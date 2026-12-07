---
type: Spec
title: Finished helper threads are archived
description: A thread another thread or a workflow started is archived by the daemon once its work is over, so the sidebar holds the person's own threads and the helpers still at work; it comes back when it is prompted.
status: stable
x-zomfy-implementation: in-progress
tags: [threads, helpers, workflows, sidebar, daemon]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
---

# Problem

Every workflow step, split part and thread an agent starts stays a live thread for good. On the
person's computer on 2026-12-07 that was 265 of 277 unarchived threads, two of them active in the
last day. They asked that a helper thread that has served its purpose be archived (2026-12-07).

# What it does

## Which threads

A **helper** is a thread with a `parentId` or `origin: 'workflow'` (a workflow's steps and the agents
they spawn, split_work's helpers, threads started with `create_session` / `create_worktree`, a bot's
workers). Side chats, the Manager and Lead chats and every thread the person started are not helpers
and are never touched.

## When

- **A workflow run's thread**, once every run it worked in is over: the run is done, the person or an
  agent stopped it, or it failed at an End. A run that failed partway or was interrupted can still be
  picked up, so its threads stay, at most a day after it ended.
- **Any other helper**: at once when its job is visibly over (it finished its worktree with
  `finish_worktree`, or its worktree is gone), else after a day without a turn. Either way only once its
  result is reported: nothing is waiting to be told to the thread that launched it, and that thread's
  split is not running. A merged split part's thread goes with its worktree, as before.

## Never

Working, waiting for the person or an approval, background tasks or wake-ups pending, an automatic
resume pending, open in a Claude terminal, pinned, one the person has written in, or one the person
unarchived.

## Coming back

A turn starting in a thread Zomfy archived unarchives it, whoever starts it (`send_prompt`, the person,
a resumed run), and its next job is judged afresh. A thread the person archived stays archived.

## What the person sees

Nothing new is written anywhere. An archived helper leaves its parent's fold for the Archived shelf,
where [an archived thread only ever is](threads-under-projects.md); it is found by search and opens as
any archived thread does. A tab it is open in stays.

# How

- `helper-archive.ts` is the one rule, pure: a thread and what is known of it in, whether to archive it
  out. `helper-archiver.ts` gathers what is known and applies it once a minute, the first time a minute
  after the daemon starts, which also clears what had piled up before this.
- **Pins are the daemon's** (`SessionInfo.pinnedAt`, `_harness/sessions/setPinned`): they were the
  window's own, where the rule could not see them. A window hands its old pins over once.
- **Written by the person**: a prompt a client sends is the person's unless it says an agent asked for
  it (`PROMPT_FROM_AGENT_META`, which `send_prompt`, `create_session` and `create_worktree` set). A
  thread from before this is read once: a message no harness marker explains and no agent's tool call
  carries is the person's. When in doubt it is theirs, and the thread stays.

# Acceptance

- Rule tests for each line under When and Never.
- Daemon tests: a turn unarchives a thread Zomfy archived and not one the person did; a thread the
  person unarchived stays; an agent's prompt does not count as the person's.
- Rehearsed on a copy of the person's threads: the pile goes, and nothing under Never goes with it.
- In a preview, a finished helper leaves its parent's fold and is on the Archived shelf.

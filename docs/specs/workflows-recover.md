---
type: Spec
title: A workflow does not stay stopped on a failure
description: A step cut short for a passing reason (its agent could not start, the connection or the daemon went, a usage limit) runs again by itself; a run that really failed is handed to the chat that started it, else to the Inbox; one nobody picked up in a day is closed.
status: stable
x-zomfy-implementation: in-progress
tags: [workflows, daemon, usage-limits, inbox]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
---

# Problem

The person asked that workflows not be left stopped on a failure (2026-12-07). What stopped them:

- **`claude` was not found for a moment.** Three of the four failed runs on their computer ended with
  the Agent SDK's "Native CLI binary for win32-x64 not found". On Windows the daemon reads the person's
  environment from the registry for each process it starts. When reading the user's half failed, it was
  taken to be empty: every folder of the user's `Path`, `claude`'s with it, looked removed by the person
  and was dropped. The next read, two seconds later, was right again; the run had already failed.
- **A restart of the daemon** (an app update) ended every running run, for the person to resume.
- **A usage limit or an API error went unnoticed.** Claude's turn ends without throwing, so the engine
  saw a step with no result, gave it the step's plain outcome and went on as if the work were done. The
  step's chat then resumed by itself at the reset, outside the run.
- **A failed run was not told to anyone.** The chat that started it read of it at its next turn,
  whenever that was.

# What it does

## A step cut short for a passing reason runs again

| Reason | Tries again |
|---|---|
| The agent could not start, its process or connection went, the provider was down or overloaded | after 30 s, 2 min, 10 min, 30 min |
| The daemon restarted | 10 s after it is back, counted among the same four tries |
| A usage or rate limit | a minute after the reset, else after 15, 30, then every 60 min, as a chat does; 12 tries |

The run stays `running`, with `run.retry` saved in it, so a restart keeps the wait. The step goes on in
the chats it was cut short in, told so, rather than in new ones. A try that gets through clears the
count. Stop ends a run that waits. A step's chat does not also resume by itself at the reset.

Anything else is a real failure: a sign-in that expired, a step with no arrow for its outcome, a folder
that is gone, a message that cut the step's turn short, a passing reason that outlasted its tries.

A comparison's runs end at a restart, as before: the comparison itself cannot pick up its queue.

## A run that really failed is handed on

- **To the chat that started it**: the daemon starts a turn there as soon as it is idle, with the run,
  the step, the reason and what it can do: look at the run, put the cause right and resume it, start
  another, or tell the person what only they can do. What a local-only step said is withheld.
- **To the person's Inbox**, once, when no such chat can take a turn: it is gone, archived, open in a
  Claude terminal, itself stopped by an error, or holds local-only data.

## One nobody picked up is closed

A day after it ended, a failed or interrupted run is no longer offered (`interrupted` is cleared) and
[its threads are archived](archive-finished-helpers.md). It can still be resumed from its page.

## `claude` is found

- A read of the Windows environment that failed in part changes nothing: the last good one stands.
- The daemon remembers where it last found `claude`, uses that while the file is there, and waits up to
  20 s for it to come back. If it does not, the turn says that Claude Code was not found on the host.

## What the person sees

A run that waits shows an hourglass and when it goes on, in place of Running.

# What it does not do

An earlier spec and branch for usage limits (`zenk-t-suzuki/workflow-usage-limit-policy`, 2026-12-01)
also let each workflow choose to switch agent, stop or skip the step, with a host default. Those are left
out: stopping and skipping are what this is against, waiting is what chats already do, and switching
agents is a feature of its own. Its recognition of Codex's and other agents' limits is kept.

# Acceptance

- Engine tests with fake turns: a passing failure runs again in the same chat and the run finishes; it
  gives up after its tries; a limit waits for the reset and is not taken for a result; a run a restart
  cut short goes on by itself, also one that was waiting; Stop ends a waiting run.
- A failed run starts a turn in its chat; with no such chat, one Inbox entry.
- A run that failed over a day ago is closed.
- An environment read whose user half fails keeps `PATH`; `claude` is found again by its last path.

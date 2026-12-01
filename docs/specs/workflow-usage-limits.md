---
type: Spec
title: What a workflow does when a step's agent hits its usage limit
description: Each workflow picks wait-and-resume, switch to a fallback agent, stop and tell the person, or skip the step when a step's agent reports a usage or rate limit; a per-host default in Settings › Agents; limits detected for Claude, Codex and ACP agents; a waiting run survives a daemon restart.
status: stable
x-zomfy-implementation: in-progress
tags: [workflows, daemon, desktop, usage-limits, codex]
sources:
  - id: request
    resource: Feature request in the Zomfy development conversation on 2026-12-01
    title: A configurable behaviour for workflow steps that hit a provider's usage limit
  - id: chat-auto-resume
    resource: Zomfy at b3fcd0a, packages/daemon/src/turn-auto-resume.ts
    title: The daemon-owned resume of a usage-limited chat (reset + 60 s, else 15/30/60 min backoff, 12 tries)
  - id: claude-detection
    resource: Zomfy at b3fcd0a, packages/daemon/src/usage-limit.ts
    title: Telling a Claude usage-limit failure apart and reading its reset time
  - id: parity
    resource: codex-and-acp-parity.md
    title: Usage-limit detection for Codex was out of scope there
  - id: codex-error-info
    resource: https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2.rs
    title: Codex App Server's `error` notification carries `codexErrorInfo` (`usageLimitExceeded`)
generated: { by: "claude-code/opus-5.5", at: "2026-12-01T00:00:00Z" }
---

# Problem

A workflow run is unattended. When a step's agent hits Claude's 5-hour or weekly limit, Codex's
limit or a rate limit, the step's turn ends with an error and the run fails, often hours before the
limit resets and with nobody watching. A chat already resumes itself when its limit resets
([auto-resume](../../packages/daemon/src/turn-auto-resume.ts)); a run did not, and a Codex or other
ACP agent's limit was not even recognised as one.

# Behaviour

## The policy

A workflow has an *On usage limit* setting (`Workflow.onUsageLimit`). Unset, it follows the host's
default (`HostSettings.workflowUsageLimit`, Settings › Agents); unset there too, it is **Wait**.

| Action | What the run does when a step's agent hits its limit |
| --- | --- |
| **Wait and resume** (`wait`) | The run pauses on the step and resumes it when the limit resets. |
| **Switch agent** (`switch`) | The step runs again at once on the fallback agent (and model) the person picked. |
| **Stop** (`stop`) | The run stops, offers Resume, and the person is told. |
| **Skip the step** (`skip`) | The step ends with the `next` outcome and the run goes on. |

- **Wait.** The run stays `running` and records `run.usageLimit`: the step, the agent that hit
  the limit, the reset the provider reported (`resetsAt`, epoch ms, or null), when the engine
  resumes (`resumeAt`), the try count and the chats that were cut short. `resumeAt` is the reset
  plus 60 s; with no reset known it is 15, 30, then every 60 minutes after the hit, as a chat's
  auto-resume. A step whose resume hits the limit again waits again; after 12 tries the run stops
  as **Stop** does. On resume a one-chat step carries on in the chat that was cut short ("your
  usage limit has reset; carry on where you left off"), so nothing is redone; a parallel step runs
  afresh.
- **Switch.** The step's prompt goes to a new chat on the fallback agent, in the same folder,
  with what the first agent said last and a note that it hit its limit partway and that its edits
  are already in the folder. The step's record names both agents (`step.fallback`). A step that
  already runs on the fallback agent, a step run in the starting chat, a fallback that hits its own
  limit, and a switch with no fallback set all **wait** instead.
- **Stop.** The run ends `stopped`, `interrupted`, with the reason, so the windows offer Resume;
  the starting chat hears it and the desktop raises a notification.
- **Skip.** Only a step with a `next` edge can be skipped (an agent step, a custom step whose
  outcomes include `next`); its summary says it was skipped for the limit. A review, a check or a
  step without that edge **waits** instead: approving or failing work unseen is not a skip.

A step's other failures (an error, a crash) are not usage limits and fail the run as before.

## Detection

`runStepTurn` reports `limit: { resetsAt }` when the step's turn ended on a usage limit, from the
turn's `usage-limit` `TurnEndMeta` notice, for every agent:

- **Claude**: as chats already do (`rate_limit_event` rejected, `error: "rate_limit"`, result text).
- **Codex Direct** (App Server): an `error` notification whose `codexErrorInfo` is
  `usageLimitExceeded`, or whose message says the usage limit was hit; the reset comes from the
  message ("try again at 3:45 PM", "try again in 2 hours 5 minutes") when it says one.
- **ACP agents** (Codex over ACP and the others): a prompt that fails with text that says a usage or
  rate limit was hit, read with the same rules and reset phrases.

The turn's error notice then carries `{ reason: 'usage-limit', resetsAt }`, so a Codex or ACP chat
also offers Resume and auto-resume as a Claude chat does.

## A waiting run outlives the daemon

`run.usageLimit` is saved with the run. A daemon that starts and finds a `running` run with
`usageLimit` set re-arms its resume (at least 10 s after start, so windows can connect) instead of
marking it interrupted. Stop on a waiting run clears the timer and ends it.

## Test hook

`ZOMFY_FAKE_USAGE_LIMIT=<agent>[:<seconds>[:<times>]]` in the daemon's environment makes the next
`<times>` (default 1) step turns on `<agent>` end as a usage limit that resets in `<seconds>`
(default 120), without calling the agent. It exists for previews and manual checks.

# UI

- **Workflow editor** (the workflow's own inspector): *On usage limit*, a choice of Host default,
  Wait, Switch agent, Stop, Skip; Switch shows an agent picker (icon and name) and an optional model.
- **Settings › Agents**, *Workflows* subsection: one row per host with the same choices (without
  Host default) and, for Switch, the fallback agent.
- **Run card** (the chat's run card, the run panel, the Workflows sidebar row): a run waiting on a
  limit shows an hourglass and the resume time (e.g. `15:42`, with the date when not today) in
  place of "Running", in the waiting tone; the step it waits on has the same mark. A step that
  switched agents shows the two agents' icons with an arrow between them. No sentence explains
  either.

# Acceptance

- With fake agents in the engine's tests: **wait** pauses with `usageLimit.resumeAt` at the reset
  plus grace and resumes the cut-short chat, then finishes; **switch** runs the step on the
  fallback agent and finishes, with `step.fallback`; **stop** ends the run stopped and
  interrupted; **skip** takes the `next` edge; a review step under **skip** waits; a run saved
  while waiting resumes after a new engine's `recover()`.
- `detectUsageLimit` recognises Codex's "You've hit your usage limit … try again at 3:45 PM" and
  "try again in 1 hour 5 minutes" and reads their reset.
- Codex Direct: an `error` notification with `codexErrorInfo: "usageLimitExceeded"` makes the turn's
  failure a usage limit.
- In a preview with `ZOMFY_FAKE_USAGE_LIMIT=claude:600`, a run's card shows the hourglass and
  resume time.

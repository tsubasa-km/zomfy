---
type: Spec
title: Workflows and their runs, handled from the chat
description: Workflows and workflow runs can be mentioned in the composer and in an agent's reply as chips; a run chip shows the run's state live and opens its card (steps, answer, stop, resume) in place; the harness tools list runs with their state, answer, stop and resume them, so neither the person nor the agent has to leave the chat for the Workflows page or read workflow-runs.json.
status: stable
x-zomfy-implementation: done
tags: [chat, composer, workflows, daemon, harness-tools, mentions]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Problem

A long-lived chat that drives workflows (the person's "影山リプレース" thread in the
lambda-migration project, which runs "移植ループ: 共通" and lanes A to D for days) keeps sending the
person to the Workflows page, and its agent keeps reading `~/.zomfy/workflow-runs.json` with Python,
because the chat cannot name a run, show it, or act on it.

## Moments found in that thread

Read with read_session and from the thread's transcript (session
`ec35d277-cbb2-467e-9100-e15fae0ecc96`), and from the step sessions of "移植ループ" (共通's 実装,
lane D's 次の1件を選ぶ).

| # | What happened | Who left the chat | Now |
|---|---|---|---|
| 1 | "止めちゃったんだけど再開できる？": a run stopped by a daemon restart. The agent said workflows cannot resume and started a new run with a rewritten task. | agent (gave up) | `resume_workflow_run`; the run's chip opens its card with Resume. |
| 2 | "俺待ちが見つかんなかった": a run waited on a human step ("人に確認(作業)") and the person could not find it; another stopped on an error and the person resumed it on the Workflows page. The agent said it had no tool to answer the step and started a new run instead. | person, agent | Live runs of the chat sit as chips above the composer; a waiting one is drawn in the question colour; its card answers in place. The agent can answer with `answer_workflow_run`. |
| 3 | The agent searched its saved tool results for the full task text of an old run, to start it again. | agent | `get_workflow_run` returns the task in full. |
| 4 | The agent read `workflow-runs.json` with Python to find which step of a run failed and with what output (run-all-tests). | agent | `get_workflow_run` returns each step's times, sessions and summary; `full: true` returns whole summaries. |
| 5 | "進捗教えて" and the hourly watcher: the agent read `workflow-runs.json` to list running and waiting runs, each run's current step, how long it had been on it and its error (six times). | agent | `list_workflow_runs` (status filter, current step with its start, last finished step's output, error, resumable). |
| 6 | The agent asked the person to "resume the 4 failed runs (17d5b065, a26adf30, b61c6bd7, 5b5f55b5) on the Workflows page"; the person did. | person | The agent resumes them itself; its reply names them as run chips, each opening its card. |
| 7 | Next steps asked the person to answer lane A's waiting step with a given text and to resume 共通 on the Workflows page. | person | `answer_workflow_run`, `resume_workflow_run`; chips in the reply. |
| 8 | The agent asked the person to stop runs ce457a1e and a923693d on the Workflows page; "ワークフローのIDは僕から見えないのでとりあえずそれっぽいのを止めた". | person | `stop_workflow_run`; a reply names runs as chips, never bare ids, and each chip opens the card with Stop. |
| 9 | The person pasted a toast ("ワークフロー「移植ループ: 共通(common)」が中断されました") and asked what to do; the agent read the JSON to find which run it was. | person, agent | The person picks the run in the `@` menu (runs listed with their state); the agent is handed its id, state and current step. |
| 10 | A step asked whether a 9:34 test run was "this workflow's own 全テスト step"; the lead read the JSON for the running runs' current steps and start times. | agent | `list_workflow_runs` gives each live run's current step and when it started. |
| 11 | When the workflow was first made, the agent read `workflows.json` with Python to see the project's workflows, and told the person to look at it on the Workflows page. | agent, person | `list_workflows`; the reply names it as a workflow chip that opens it. |

# What it does

## Mentions

Two new kinds, written and drawn like the others (thread-and-project-mentions.md):

| Mention | Text | Chip | Click |
|---|---|---|---|
| Workflow | `@workflow:<name>#<workflow id>` | workflow icon, the name | the Workflows page on that workflow |
| Run | `@run:<workflow name>#<run id>` | a state dot, the workflow's name | the run's card, in a popover beside the chip |

`<name>` is percent-encoded as a thread's title is. The run chip's dot is the run's state, live:
running (a turning ring), waiting for the person (the question colour, filled, with a halo),
done (green), failed (red), stopped (a still grey ring), so the states differ in shape as well as
colour. The card in the popover is the card a chat shows for a run it
started: the steps with their outcomes, the question and an answer box when it waits, Stop while
it is live, Resume when it can be resumed, and Open the run (the Workflows page on the run).

A file can also be written `@file:<path>` (from the chat's folder), for agents.

## The `@` menu

Lists the chat's project's workflows and recent runs after files and MCP servers. A typed query
puts names that start with it first, as for servers. `@workflow:` narrows to workflows, `@run:`
to runs. Runs come live first, then newest; a run row shows its state dot, the workflow's name
and the step it is on.

## What the agent reads

The daemon expands a person's mention as it does a thread's:

- `@workflow:<name>#<id>` → `` `<name>` (workflow) `` and a line: ``Workflow `<name>` is workflow
  `<id>` of this project; list_workflows with includeGraph shows its steps, run_workflow starts it.``
- `@run:<name>#<id>` → `` `<name>` (workflow run) `` and a line: ``Run `<id>` of workflow `<name>`:
  <status>, on step `<step>` [, waiting for: "<question, 300 chars>"]; read it with
  get_workflow_run.`` A run not on this host: ``Run `<id>` of workflow `<name>`; read it with
  get_workflow_run.``

## Agents mention too

An agent's reply draws `@project:`, `@thread:`, `@workflow:`, `@run:`, `@file:` and `@mcp:`
mentions as the same chips. A bare `@path` stays text in an agent's reply (it could be a package
or an address). Every chat (not helpers and workflow steps) gets this in its system prompt, fixed
text so the prompt cache holds (MENTION_HINT):

> Zomfy draws these mentions in your replies as chips the person can click: `@project:<name>`,
> `@thread:<title>#<session id>`, `@workflow:<name>#<workflow id>`, `@run:<workflow name>#<run
> id>` (a live card of the run: its steps and state, and Answer, Stop, Resume), `@file:<path from
> your folder>`, `@mcp:<server>`. In names, percent-encode spaces, %, @, # and backticks. The
> harness tools give the ready text in a `mention` field. Write a mention as plain text, not in
> backticks or a link. Name a workflow run by its mention, never by a bare id: the person cannot see
> run ids.

## Runs above the composer

A chat's runs that are live (running, waiting) or interrupted and resumable sit as run chips in a
row just above its composer, in a fixed place. A waiting one is filled with the question colour, so
"which run waits for me" is seen without reading. The row is absent when there are none.

## Harness tools

- `list_workflows`: each recent run also has `mention`, `currentStep`.
- `list_workflow_runs` (new, read-only): the project's runs newest first; `status` (`live` =
  running or waiting, or one status), `workflowId`, `limit` (20, at most 50). Each: `runId`,
  `mention`, workflow name and id, status, the task's first 200 characters, `currentStep` (label,
  startedAt, minutes on it), `waitingFor` (300 characters), `lastStep` (label, outcome, endedAt,
  the first 400 characters of its summary, error), `endReason`, `interrupted`, `resumable`,
  `startedFromThisChat`, createdAt, endedAt.
- `get_workflow_run`: adds `mention`, the whole `task`, the run's workspace (id, path), createdAt,
  endedAt, endReason, interrupted, resumable, `waiting` (reason and question), and per step
  startedAt, endedAt and sessionIds. Summaries are cut to 1500 characters; `full: true` gives them
  whole. Local-only steps stay withheld.
- `answer_workflow_run` (new): answers what a waiting run asks (a human step, a question passed on,
  a round limit, where "stop" ends it). For the person's instructions or what is this chat's to
  decide; otherwise ask the person.
- `stop_workflow_run`, `resume_workflow_run` (new).

None of them is read-only except the lists and get; they are asked as other harness actions are.

# Acceptance checks

- Unit tests: parsing `@workflow:` and `@run:` (names with spaces and `#`), `@file:`, agent-mode
  parsing that ignores bare `@path`; the `@` menu's ordering with workflows and runs and the
  `@workflow:` / `@run:` filters; the daemon's expansion for a known run, an unknown run and a
  workflow; the tool runner's list_workflow_runs filter and get_workflow_run fields.
- On screen (preview): a run chip in an agent reply shows its state dot and opens the card; the
  `@` menu lists workflows and runs; the row above the composer shows a waiting run in the question
  colour.

# Out of scope

- Dragging a workflow or a run from the Workflows page onto a composer.
- Runs of a project on another host than the chat's (the chip shows without a live dot).

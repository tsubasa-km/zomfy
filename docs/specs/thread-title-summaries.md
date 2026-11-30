---
type: Spec
title: Summarize the first message into a thread title
description: One title order for every agent (the person's name, the agent's own title, an opt-in summary for unnamed Codex threads, the first prompt), with the switch on the host × agent Agents page.
status: stable
x-zomfy-implementation: done
tags: [chat, daemon, desktop, settings]
sources:
  - id: request
    resource: Feature request in the Zomfy development conversation on 2026-11-27
    title: Opt-in titles summarized by the model that starts the thread
  - id: current-title
    resource: Zomfy at 35a723d, packages/daemon/src/harness-agent.ts lines 532–549
    title: Initial naming from the first prompt
  - id: native-title-request
    resource: Follow-up on thread naming in the Zomfy development conversation on 2026-11-27
    title: Reuse agent-provided titles and avoid a duplicate request
  - id: claude-session-info
    resource: https://platform.claude.com/cookbook/claude-agent-sdk-05-building-a-session-browser
    title: Claude Agent SDK session metadata
  - id: codex-thread-info
    resource: https://learn.chatgpt.com/docs/app-server
    title: Codex App Server thread metadata and title notifications
  - id: parity
    resource: codex-and-acp-parity.md
    title: First-prompt titles and agent titles for every agent
  - id: settings-scope
    resource: settings-host-agent-scope.md
    title: Settings pages scoped to a host and an agent
generated: { by: "codex/gpt-6", at: "2026-11-27T07:24:30Z" }
---

# Problem

New threads use the start of the first message as their title. Long prompts can begin with context
that makes the resulting thread hard to recognize in the list.[^current-title] People can opt in
to a short title that describes what they asked for.[^request] When the agent already supplies a
title, the thread should use it and skip a second model request.[^native-title-request]

# Behavior

## One title order

A thread's title comes from the first of these that applies; this is the only title rule, for
every agent (the parity spec's first-prompt and agent-title rules are part of it).[^parity]

1. **The person's name.** A rename always holds; no automatic title replaces it, even one with the
   same text.
2. **The agent's own title**: ACP `session_info_update.title` for the thread's own session, App
   Server `thread/name/updated` or the thread name `thread/start`, `thread/resume` and
   `thread/read` return, and Claude Code's session metadata (`customTitle`, `ai-title`).
   [^claude-session-info][^codex-thread-info] It replaces New thread, the first-prompt title and
   a summary, and a later agent title replaces an earlier one.
3. **Zomfy's summary** (opt-in, Codex only; below).
4. **The first prompt**: a thread still named `New thread` takes the first 40 characters of the
   next prompt the person (or an agent through the harness tools) sends. Harness notes, resumed
   and woken turns never name it.[^current-title]

The daemon keeps `autoTitle` (the automatic title's text) and `autoTitleSource` (`prompt`,
`agent` or `summary`) on the record. While the title equals `autoTitle` (or is `New thread`), an
automatic title may replace it; a rename clears both. The source is kept apart from the text, so
an agent title equal to the first prompt still counts as the agent's and stops a summary.

## The summary switch

- **Settings › Agents**, with **Codex** picked in the page's host and agent pickers,[^settings-scope]
  has **Summarize thread titles**, a switch for the picked host (`HostSettings.summarizeThreadTitles`).
  It starts off, including when a saved host has no value for it.
- Only a thread the person starts gets title work: the first prompt typed in the window, not a
  bot's, a workflow step's, a split helper's, a side chat's or a forked or imported thread's
  (those have a title already).
- After the first turn of such a Codex thread ends normally, Zomfy asks Codex for the thread's own
  name (`thread/read` over Direct, `session_index.jsonl` in `CODEX_HOME` over ACP), whatever the
  switch says, and adopts it. With the switch on and no name, it starts **at most one** summary
  request for the thread. Later turns never start one.
- The request runs `codex exec --ephemeral` with the first turn's account (its `CODEX_HOME` and
  environment) and effective model at low reasoning effort, user config, rules, hooks, shell,
  apps, web search and multi-agent off, read-only sandbox, in a temporary folder. It is skipped
  when the host's or project's Codex config names another provider, base URL or profile, and when
  Codex over ACP runs a custom command (another installation or account may be behind it).
- It sends the instructions and at most the first 4000 characters of the first message, to the
  same provider and account the turn used; nothing else from the thread. It is not stored in
  Codex's history.
- An agent title that arrives first, a rename, the thread's deletion, a change of its agent or
  turning the switch off cancels a pending request (the process is stopped) or drops its result.
  It gives up after 45 s. Errors and empty results keep the title already there.
- The normal turn starts and streams without waiting for any of this.

## Claude

Claude makes no extra title request. After each turn of a Claude thread still on its first-prompt
title, Zomfy reads Claude's session metadata (and the turn's transcript head and tail, for another
`CLAUDE_CONFIG_DIR`); after the first turn of a thread the person started it looks again a few
times over about 50 s. A first-prompt preview (`last-prompt`) is not a title.

# Scope

The feature applies when a person starts a new thread. Existing conversations and names, imported
history, and threads started by a bot, workflow or automation have no title job. Subsequent sends
do not generate a title. The existing manual rename works at any time.

# Acceptance

- With the switch off, sending a first message makes no extra title request. The host remembers
  the switch across restarts, and older settings load as off.
- Claude makes zero extra title requests even when its own title is missing or late. A title
  supplied by Claude is shown in the thread.
- With the switch on, Codex runs the normal turn first and asks for a title only when the backend
  leaves the thread unnamed. The request uses the actual model from the turn, including an
  explicitly selected model or the effective default. The sidebar and tab receive the result.
- A backend title available before the request prevents it. A backend title arriving during or
  after the request takes priority. Test this with a title equal to the first-message title too.
- Neither automatic path overrides a manual rename. Repeated sends, prior conversations and
  explicitly named threads make no extra request.
- Settings › Agents shows the switch with Codex picked and not with other agents.

[^request]: Opt-in titles summarized by the model that starts the thread.
[^current-title]: Initial naming from the first prompt.
[^native-title-request]: Reuse agent-provided titles and avoid a duplicate request.
[^claude-session-info]: Claude Agent SDK session metadata.
[^codex-thread-info]: Codex App Server thread metadata and title notifications.
[^parity]: First-prompt titles and agent titles for every agent.
[^settings-scope]: Settings pages scoped to a host and an agent.

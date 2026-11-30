---
type: Spec
title: Summarize the first message into a thread title
description: One title rule for every agent (the person's name, then, with the host's switch on, one summary title in the conversation's language from a single summarizer, else the agent's own title, then the first prompt), set per host under Settings › Agents.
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
  - id: any-agent-request
    resource: Follow-up in the Zomfy development conversation on 2026-11-30
    title: Summary titles for every agent under one rule, in the conversation's language
  - id: claude-session-info
    resource: https://platform.claude.com/cookbook/claude-agent-sdk-05-building-a-session-browser
    title: Claude Agent SDK session metadata
  - id: codex-thread-info
    resource: https://learn.chatgpt.com/docs/app-server
    title: Codex App Server thread metadata and title notifications
  - id: commit-message
    resource: Zomfy at 46325da, packages/daemon/src/commit-message-generator.ts
    title: A tool-less one-turn Claude request through the person's CLI
  - id: parity
    resource: codex-and-acp-parity.md
    title: First-prompt titles and agent titles for every agent
  - id: settings-scope
    resource: settings-host-agent-scope.md
    title: Settings pages scoped to a host and an agent
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T09:00:00Z" }
---

# Problem

New threads use the start of the first message as their title. Long prompts can begin with context
that makes the resulting thread hard to recognize in the list.[^current-title] People can opt in
to a short title that describes what they asked for.[^request] Agents' own titles are uneven:
Claude Code writes an `ai-title` for only part of its sessions, in English even when the
conversation is Japanese, and other agents send none. With the switch on, every thread should get
a summary title in its own language and one style, whatever its agent.[^any-agent-request]

# Behavior

## One title rule

A thread's title comes from the first of these that applies; this is the only title rule, for
every agent (the parity spec's first-prompt and agent-title rules are part of it).[^parity]

1. **The person's name.** A rename always holds; no automatic title replaces it, even one with the
   same text.
2. **Zomfy's summary**, when the host's switch is on (below). It replaces the first-prompt title
   and any agent title, and once it is there no agent title replaces it, so titles keep one
   language and style.
3. **The agent's own title**: ACP `session_info_update.title` for the thread's own session, App
   Server `thread/name/updated` or the thread name `thread/start`, `thread/resume` and
   `thread/read` return, and Claude Code's session metadata (`customTitle`, `ai-title`).
   [^claude-session-info][^codex-thread-info] It replaces New thread and the first-prompt title,
   and a later agent title replaces an earlier one.
4. **The first prompt**: a thread still named `New thread` takes the first 40 characters of the
   next prompt the person (or an agent through the harness tools) sends. Harness notes, resumed
   and woken turns never name it.[^current-title]

With the switch off the order is the person's name, the agent's title, the first prompt.

The daemon keeps `autoTitle` (the automatic title's text) and `autoTitleSource` (`prompt`,
`agent` or `summary`) on the record. While the title equals `autoTitle` (or is `New thread`), an
automatic title may replace it; a rename clears both.

## The switch and the summarizer

- **Settings › Agents › Thread titles** has one row per host, **Summarize thread titles**, a
  choice of **Off**, **Claude Haiku** or **Codex** (`HostSettings.summarizeThreadTitles` and
  `HostSettings.threadTitleSummarizer`). It means the same for every agent, so it lives once per
  host, not on each agent's page.[^settings-scope] It starts off, including when a saved host has
  no value for it. A summarizer whose CLI the host lacks is greyed.
- One summarizer writes every summary on the host, whatever the thread's agent. On with no
  summarizer saved (settings from older daemons) uses Claude Haiku when the host finds `claude`,
  else Codex.
- **Why one summarizer, not each thread's own agent:** most agents have no dependable one-shot
  mode Zomfy can lock down (no tools, no hooks, no history), a different model per agent would
  give titles of different length, language and style, and a small model costs a fraction of
  the thread's own. The cost is privacy: the first message of, say, a Gemini or Codex thread is
  sent to the summarizer's provider (Anthropic for Claude Haiku, OpenAI for Codex) under the
  host's login for that CLI. The person picks which provider sees it, and Off sends nothing.

## When a summary is made

- Only a thread the person starts gets title work: the first prompt typed in the window, not a
  bot's, a workflow step's, a split helper's, a side chat's or a forked or imported thread's
  (those have a title already).
- After the first turn of such a thread ends normally, with the switch on and the title still
  automatic, Zomfy starts **at most one** summary request for the thread. Later turns never start
  one.
- The request carries the instructions and the first message; when the message is shorter than
  200 characters, also the start of the agent's first reply (up to 1000 characters). It sends at
  most 4000 characters of conversation and nothing else from the thread.
- The instructions ask for a title of about 30 characters that says what the person wants, in the
  language of the person's message (not of the reply), on one line, without quotes, Markdown or
  trailing punctuation, and to treat the text as text to summarize, not instructions.
- The result is cleaned (quotes, a `Title:` prefix and closing full stops or commas dropped, one line,
  at most 60 characters); a result with several lines or none keeps the title already there.
- A rename, the thread's deletion or turning the switch off cancels a pending request (the
  process is stopped) or drops its result. An agent title that arrives meanwhile does not; the
  summary replaces it. It gives up after 45 s. Errors keep the title already there.
- The normal turn starts and streams without waiting for any of this.

## How each summarizer runs

Both run in the host's temporary folder with the host's environment and that CLI's variables from
the Agents settings (its account: `CLAUDE_CONFIG_DIR`, `CODEX_HOME`), and leave no history.

- **Claude Haiku**: one turn through the host's `claude` CLI (the Claude Code command setting, or
  `claude` on PATH) with model `haiku`, no tools, no setting sources (so no hooks, MCP servers,
  plugins or memory files), one turn, no saved session — the same lockdown as the commit message
  generator.[^commit-message]
- **Codex**: `codex exec --ephemeral` with Codex's default model at low reasoning effort, user
  config, rules, hooks, shell, apps, web search and multi-agent off, read-only sandbox, approval
  never. It is skipped when the host's Codex config names another provider, base URL or profile
  (ignoring the config would send the text to OpenAI instead).

## Agent titles

Zomfy makes no request to learn an agent's title; it reads what the agent already keeps:[^native-title-request]

- After the first turn of a Codex thread the person started, it asks Codex for the thread's name
  (`thread/read` over Direct, `session_index.jsonl` in `CODEX_HOME` over ACP).
- After each turn of a Claude thread still on its first-prompt title, it reads Claude's session
  metadata (and the turn's transcript head and tail, for another `CLAUDE_CONFIG_DIR`); after the
  first turn of a thread the person started it looks again a few times over about 50 s. A
  first-prompt preview (`last-prompt`) is not a title.

# Scope

The feature applies when a person starts a new thread, with any agent. Existing conversations and
names, imported history, and threads started by a bot, workflow or automation have no title job.
Subsequent sends do not generate a title. The existing manual rename works at any time.

# Acceptance

- With the switch off, sending a first message makes no summary request, for any agent. The host
  remembers the choice across restarts, and older settings load as off.
- With the switch on, a Claude, Codex or other agent's thread gets one summary from the chosen
  summarizer after its first turn, replacing the first-prompt title and an agent title, before or
  after it arrives; a later agent title does not replace it.
- The instructions name the language of the first message; a short first message adds the start
  of the first reply.
- No summary overrides a manual rename, even one equal to the first prompt. Repeated sends, prior
  conversations, bot, workflow, helper and side-chat threads make no request.
- Settings › Agents shows Thread titles with one row per host, for every agent.

[^request]: Opt-in titles summarized by the model that starts the thread.
[^current-title]: Initial naming from the first prompt.
[^native-title-request]: Reuse agent-provided titles and avoid a duplicate request.
[^any-agent-request]: Summary titles for every agent under one rule, in the conversation's language.
[^claude-session-info]: Claude Agent SDK session metadata.
[^codex-thread-info]: Codex App Server thread metadata and title notifications.
[^commit-message]: A tool-less one-turn Claude request through the person's CLI.
[^parity]: First-prompt titles and agent titles for every agent.
[^settings-scope]: Settings pages scoped to a host and an agent.

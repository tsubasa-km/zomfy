---
type: Spec
title: Each agent has its own settings, picked at the top of the Agents page
description: Settings › Agents picks a host and an agent at the top and shows that agent's own section in one fixed layout for every agent (Claude Code, Codex and the ACP agents alike); the settings that apply to every agent sit apart; Claude's command moves into its own section by a one-time migration.
x-zomfy-implementation: in-progress
tags: [desktop, daemon, settings, agents]
generated: { by: "claude-code/opus-5.5", at: "2026-12-09T08:00:00Z" }
---

# Problem

Issues #40 and #48: Settings treats Claude Code as the agent and the others as extras.

- Settings › Agents opens with a **Claude Code** block (its command and version for every host)
  laid out like the general settings, above and apart from **Chat agents**, where Codex and the ACP
  agents are set. The person reads Claude's options as general ones, and wants them in Claude's own
  section, beside Codex's and the others'.
- Each agent's settings are shaped differently: Claude's command is a host setting
  (`settings.json` `claudeExecutablePath`) while every other agent's is a launch setting
  (`chat-agents.json`), and Claude's section hides the command field; Codex over Direct has no
  command field at all; only Claude has a version check and an Update button.
- General settings are worded for Claude: "Default permissions" says "new Claude threads" though it
  applies to every agent, and the finished / needs-you / error notifications say "Claude …" for a
  Codex or Gemini thread too.

[Settings pages scoped to a host and an agent](settings-host-agent-scope.md) already put a host and
agent picker on Agents › Chat agents; this spec makes that picker the page and puts every agent,
Claude included, under it.

# Today

| Setting | Where it is set | Stored | Applies to |
|---|---|---|---|
| Default agent | Agents, top | window (`defaultChatAgent`) | every agent |
| Default permissions | Agents, top | window (`defaultPermissionMode`) | every agent, mapped per agent ([parity](codex-and-acp-parity.md)); worded for Claude, and passed only when a chat switches **to** Claude |
| Claude Code command · host | Agents › Claude Code, one row per host | host `settings.json` `claudeExecutablePath` | Claude only |
| Claude Code version · host, Update | Agents › Claude Code, one row per host; status bar Hosts menu | not stored (`claude --version`, `claude update`) | Claude only |
| Summarize thread titles · host | Agents › Thread titles, one row per host | host `settings.json` | every agent; summarizer is Claude Haiku or Codex |
| State, install link, Reload | Chat agents, picked pair | not stored | every agent |
| Command | Chat agents, picked pair | host `chat-agents.json` `command` | ACP agents and Codex over ACP; hidden for Claude and Codex Direct |
| Environment | Chat agents, picked pair | host `chat-agents.json` `env` | every agent |
| Codex connection (ACP / Direct) | Chat agents, picked pair | host `chat-agents.json` `codexConnection` | Codex only |
| Claude in Chrome | Chat agents, picked pair; Project Settings override | host `chat-agents.json` `claudeChrome`, `Project.claudeChrome` | Claude only |
| Consent | Chat agents, picked pair | host `chat-agents.json` `consent` | guarded agents (Antigravity) |
| Secrets | Secrets & environment, same picked pair | host `secrets.json` + OS credential store | every agent |
| Notifications | Notifications | window | every agent; titles say "Claude" |
| New thread defaults (model, effort) | Project Settings | project | Claude and Codex only |

What Codex and the ACP agents cannot set today: Codex Direct's executable; a version check with an
Update action (they get an "update available" line from the npm check only); a place of their own
for an agent-specific switch (the launch schema has fixed `claudeChrome` and `codexConnection`
fields). Model and effort defaults for ACP agents other than Codex, connectors, and sign-in are
outside this spec.

# What the person sees

## Settings › Agents

```
 [▣ Windows ▾]   (●Claude) (●Codex) (●Gemini) (●OpenCode)  [⋯ 6]          ← picker row
 ──────────────────────────────────────────────────────────────────────
 ●  Claude Code                              2.1.332 ▲   [Update]  [⟳]    ← identity row
    Command        [ claude                     ]                          ← common rows
    Environment    CLAUDE_CONFIG_DIR  [••••••]  …
                                                                            ← space
    Claude in Chrome                                   [  ◯ ]               ← this agent's own rows
```

- **Picker row at the top**: the host (its connection icon and name) and the agents that host knows
  as chips, each its icon and name. The picked chip is filled. A chip's state is a mark on the chip:
  an amber dot for an update or an outdated version, a shield for a guarded agent that is off; an
  agent not installed is greyed. Agents not installed on the host collect behind one `⋯ N` chip at
  the end, which opens a menu of them (greyed, their state the tooltip). Chips keep the catalog
  order, so an agent is always in the same place.
- The pair is remembered and shared with Secrets & environment (`settingsHost`, `settingsAgent`) as
  today; changing either swaps the section below at once.
- **One layout for every agent**, in fixed positions:
  1. **Identity row**: icon, name, version (amber when outdated or an update is out), the action for
     what the host lacks (Update, Install guide, Get the adapter, How to update) in one slot,
     Reload.
  2. **Common rows**: Command, Environment. Every agent has both, Claude included.
  3. **The agent's own rows**, after a space and with no heading: Claude in Chrome for Claude; the
     connection (ACP / Direct) for Codex; the consent block for a guarded agent. An agent with none
     ends after the common rows.
- **Command** is the program Zomfy starts for that agent on that host, empty meaning the catalog's:
  for Claude, the `claude` CLI the Agent SDK runs; for an ACP agent, its ACP server's command line;
  for Codex, the command of the connection picked, kept apart for ACP (`command`) and Direct
  (`appServerCommand`) so switching keeps both (decision 3). The placeholder shows what empty runs.
- The identity row's action slot holds Update only for Claude (`claude update`); another agent with
  a newer release shows How to update there (decision 4).
- Helper sentences under rows go: the field labels, the placeholder and the identity row carry it.
  Errors stay as words next to the row that failed.

## The settings for every agent, apart

Default agent, Default permissions and Summarize thread titles (one row per host) are not under the
picker: they apply whatever agent a thread runs. They have their own Settings page, `Agent defaults`,
just above `Agents` in the sidebar (decision 1). "Default
permissions" is worded for every agent, and the mode is passed when a chat switches to any agent,
not only to Claude.

## Elsewhere

- **Notifications** name the thread's agent: "Codex finished · zomfy", "Gemini needs you · zomfy".
- **Status bar › Hosts menu**: every agent the host has with an update or an outdated version shows
  its icon and the amber mark, with Update (Claude) or How to update (decision 5).
- **Labels elsewhere that name Claude for every agent** say the thread's agent, or no agent:
  - the last turn's cost hint in the agent panel ("as Claude reports it", `AgentPanel.tsx`);
  - the effort default ("Claude's default", `session-option-labels.ts`,
    `NativeChatSessionOptionPicker.tsx`) names the thread's agent;
  - the usage-limit banner ("Claude usage limit reached", `NativeChatTurnRecovery.tsx`) names the
    thread's agent;
  - the floating pane's empty state ("Use + to start Claude here", `FloatingPane.tsx`);
  - the workflow node "Runs in the thread that started the run (Claude)" (`workflow-nodes.tsx`);
  - the manager's empty-state example "Start Claude in a new worktree…" (`ManagerEmptyState.tsx`);
  - the usage limits' account names come from `chatAgentLabel` instead of a fixed `PROVIDER_NAMES`
    (`UsageLimitsSection.tsx`).

  Fork and Compact stay marked Claude only: only Claude has them.
- **Settings search**: a hit on an agent's own setting (Claude in Chrome, Codex connection, an
  agent's name) opens Agents with that agent picked.

# Where each setting lives

| Setting | Place | Stored |
|---|---|---|
| Default agent | general | window, unchanged |
| Default permissions | general | window, unchanged |
| Summarize thread titles | general, a row per host | host `settings.json`, unchanged |
| Notifications | Notifications page | window, unchanged; titles name the agent |
| Version, Update / install action | agent section, identity row | not stored |
| Command | agent section, common | host `chat-agents.json` `<agent>.command` (Claude's moves here) |
| Environment | agent section, common | host `chat-agents.json` `<agent>.env`, unchanged |
| Codex Direct command | Codex section, common (Command, while Direct is picked) | host `chat-agents.json` `codex.appServerCommand`, new |
| Codex connection | Codex section, own | host `chat-agents.json` `codex.codexConnection`, unchanged |
| Claude in Chrome | Claude section, own | host `chat-agents.json` `claude.claudeChrome`, unchanged |
| Consent | guarded agent's section, own | host `chat-agents.json` `<agent>.consent`, unchanged |
| Secrets | Secrets & environment, same pair | unchanged |

`HostSettings.claudeExecutablePath` is removed from the protocol; Claude's executable is read from
Claude's launch settings, the same place as every other agent's command. `chat-agents.json` stays
apart from the broadcast `settings.json` (it holds environment values).

# Moving stored settings

One-time, by each host's daemon when it loads its settings, with no fallback read afterwards:

- `settings.json` `claudeExecutablePath`, when set, becomes `chat-agents.json` `claude.command`
  (written with mode 0600, as that file always is), and the key is removed from `settings.json`.
  It wins over a `claude.command` already there, which no code read until now.
- After the move nothing reads `claudeExecutablePath`; a newer client sends no such key and an
  older daemon's key, if it ever appeared again, is ignored.
- Window settings need no move: `settingsHost`, `settingsAgent`, `defaultChatAgent` and
  `defaultPermissionMode` keep their names and meaning.

# Not in this spec

- Project Settings' per-agent rows (Claude in Chrome override, new thread defaults for Claude and
  Codex) keep their place; a later spec gives Project Settings the same picker (decision 6).
- Host-wide default model and effort per agent, connectors for agents other than Claude, sign-in for
  agents other than Claude, more title summarizers.

# Acceptance

- Settings › Agents shows the host and agent picker at the top and nothing of any agent above it;
  the Claude Code block and its per-host rows are gone.
- Picking Claude, Codex or an ACP agent shows its section in the same layout: identity row, Command,
  Environment, then its own rows. Claude's section has a Command field; changing it changes the CLI
  the next Claude turn on that host runs and the version shown.
- A host whose `settings.json` had `claudeExecutablePath` shows that path in Claude's Command after
  the update, `settings.json` no longer has the key, and Claude turns run that path.
- Default agent, Default permissions and thread titles are outside the picker and say nothing about
  Claude; switching a chat to Codex or an ACP agent applies the default permission mode.
- A Codex or ACP thread's notification names its agent, and so do its effort default and its
  usage-limit banner; the other labels listed above no longer name Claude for every agent.
- Codex keeps a Command for ACP and one for Direct; a Direct Codex chat starts the Direct one.
- The Hosts menu shows the update mark of any agent with one.
- A search for "Chrome" or "Codex connection" opens Agents with that agent picked.
- Checked on screen in a preview: the picker with one and several hosts, Claude, Codex (ACP and
  Direct), an ACP agent, a not-installed agent and Antigravity off, in light and dark.

# As built

- The effort default's "Claude's default" (`session-option-labels.ts`,
  `NativeChatSessionOptionPicker.tsx`) is left as it is: only Claude chats and new Claude threads
  show that picker, so it already names the thread's agent. The notifications already named the
  thread's agent on `development` when this was built.
- A workflow step run in the thread that started the run shows a reply mark instead of Claude's icon.
- Another agent's version shows only when the host's update check found a newer one
  (`installed → latest`, amber); Claude's always shows.

# Decisions

Decided by the person on 2026-12-10, each as recommended.

1. **The settings for every agent** have their own Settings page, `Agent defaults`, just above
   `Agents`; the picker stays at the very top of Agents and nothing general sits among one agent's
   rows. (Not: a block under the agent's section, or a `General` chip among the agents.)
2. **The agent picker** is chips with icon and name, the not-installed ones behind `⋯ N`, so the
   agents and their states are seen at a glance, each in a fixed place. (Not: today's dropdown.)
3. **Codex's command** is one Command row whose value belongs to the connection picked, stored as
   `command` (ACP) and `appServerCommand` (Direct): the ACP server and the App Server are different
   programs. (Not: one value for both.)
4. **Update** is a button only for Claude (`claude update`); the other agents show How to update in
   the same slot, since Zomfy does not know how they were installed. (Not now: Zomfy updating
   npm-installed agents.)
5. **The status bar Hosts menu** shows every agent with an update or an outdated version, its icon
   and the amber mark, with Update or How to update. (Not: Claude only.)
6. **Project Settings' agent rows** stay as they are; a later spec gives Project Settings the same
   picker. (Not here.)

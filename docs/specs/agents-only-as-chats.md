---
type: Spec
title: Zomfy opens agents only as chat threads, never in a terminal
description: Every way Zomfy started an agent CLI in a terminal goes (the quick pick's terminal agent entries, the launch dialog, CLI detection, agent icons on terminal tabs, Continue in Terminal), and an agent quick command starts a chat thread with its chat agent and sends its prompt.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, protocol, terminal, chat, quick-commands]
generated: { by: "claude-code/opus-5.5", at: "2026-12-10T00:00:00Z" }
sources:
  - { id: pins, resource: "/specs/new-tab-menu-and-pins.md", title: "Spec: the + quick pick and pins" }
  - { id: repo, resource: "/specs/repo-zomfy-folder.md", title: "Spec: a repository's .zomfy folder shares its commands" }
  - { id: places, resource: "/specs/quick-command-destinations.md", title: "Spec: where a quick command is saved" }
---

# Problem

Zomfy had two ways to work with an agent: a chat thread, and the agent's own CLI in a terminal tab
(started from the `+` quick pick, the launch dialog, an agent quick command, or a chat's Continue in
Terminal). The terminal way carried its own catalog of two dozen CLIs, a PATH probe, prompt quoting
for each shell, title sniffing for tab icons, and a lock that kept a chat from taking turns while
`claude` ran its conversation in a terminal. The person decided on 2026-12-10 to remove all of it
("全部消す"): an agent in Zomfy is a chat thread.

# What goes

- **The `+` quick pick's terminal agent entries**: `Agent › <agent> › In a terminal`, `With a prompt…`
  and `Refresh Agents`. Each agent's branch keeps `New thread`; the workflows stay under Agent.
- **The agent launch dialog and menu** (the agent picked, a first prompt, started in a terminal).
- **Agent CLI detection** on the host (`agentsDetect`) and **launching a CLI in a terminal**
  (`createTerminal`'s `agent` and `prompt`, a terminal's `agent`).
- **Agent icons on terminal tabs**: a terminal tab shows the terminal glyph, whatever runs in it.
- **The protocol's terminal agent catalog** (`tui-agents.ts`). What chats need from it (each chat
  agent's name and its vendor's page) moves to the chat agent list.
- **Continue in Terminal** on a chat (the tab menu and the thread's right-click menu), its request,
  and everything that kept a chat from taking turns while `claude` had its conversation in a
  terminal: the refused prompt with "This conversation is open in a Claude terminal", and that reason
  in reports to a launcher, finished-helper archiving, splits and workflow recovery.
- Where Zomfy told the person to run `/mcp` "in a Claude terminal", it says instead: run `claude` in
  a terminal and type `/mcp` there.

What a chat records when the person unarchives it (`keptOpen`) stays: it belongs to
[finished helper threads are archived](archive-finished-helpers.md), not to the terminal. The agent
icon component the chats share (`TuiAgentIcon`) keeps its name, to leave the 34 files that import it
alone; it now shows only the chat agents' marks, and a letter for any other id.

# What changes

## An agent quick command starts a chat thread

- Running a quick command of the agent kind (the dialog's `Agent`, a repository entry with `agent:`)
  starts a new chat thread with that chat agent in the pane's tools' folder, as a tab of the pane,
  and sends the prompt as its first message. From a terminal's right-click menu it does the same.
- Its agent is one of Zomfy's chat agents (the ids `CHAT_AGENT_IDS` lists). The dialog's agent list
  offers only those, without the guarded ones (`GUARDED_CHAT_AGENTS`), which no saved prompt may
  drive.
- A saved quick command, or a repository entry, whose agent is not one of those (a CLI only the
  terminal knew, such as `aider`), or a guarded one, stays in its place in the quick commands menu,
  the `+` quick pick and the header pins, greyed, with the reason on hover, and cannot run. So does
  one whose chat agent this host cannot run now (not installed, not turned on), with the host's
  reason. Editing it in the dialog lets the person pick a chat agent.
- The repository file's format does not change: `agent:` and `prompt:` as before. The daemon no
  longer drops an entry whose agent it does not know; it lists it, and the window greys it.

## Pins of removed leaves go, once

The window's settings drop the pins `agent:<agent>`, `prompt:<agent>` and `refresh-agents` once, in
a settings revision. Nothing reads those ids afterwards.

# Acceptance

- The `+` quick pick lists no `In a terminal`, `With a prompt…` or `Refresh Agents`; each agent's
  branch holds `New thread`.
- An agent quick command starts a chat thread in the tools' folder and the prompt arrives as its first
  message; one with a non-chat agent is greyed with its reason on hover and does nothing when picked.
- A terminal tab never shows an agent icon; a chat has no Continue in Terminal.
- Saved settings with `agent:claude`, `prompt:codex` and `refresh-agents` pins come back without
  them, the other pins kept in order.
- `bun run typecheck`, `bun run arch:check` (no baseline raised) and the tests of `apps/desktop`,
  `packages/daemon`, `apps/mobile` and `packages/relay-contract` pass; the docs validate.

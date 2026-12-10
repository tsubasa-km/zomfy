---
type: Spec
title: Mentions split by sigil, the same whatever agent runs the chat
description: "`/` commands, `$` skills and connectors, `@` files and folders, `#` Zomfy things (threads, projects, workflows, runs, worktrees, branches); every pick is a typed chip stored as one canonical link, `[label](zomfy://<kind>/<ref>)`, which the daemon translates per agent at send time and agents write in replies."
status: stable
x-zomfy-implementation: done
tags: [chat, composer, mentions, daemon, codex, acp]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
---

# Problem

Everything a person can point at in the composer went through `@` (files, MCP servers, projects,
threads, workflows, runs) or `/` (commands and skills), each in its own text form, and what the agent
received was Claude's form. A Codex or ACP chat got `/skill` text it may not expand, and `@path` it
does not read. People also cannot tell from the menus which character opens which list.

# What it does

## Four sigils, the same for every agent

| Sigil | Opens | Lists |
|---|---|---|
| `/` | at the start of a message | the agent's commands, skills among them (as before) |
| `$` | after a space or at the start | skills and connectors (MCP servers): the agent's abilities |
| `@` | after a space or at the start | files and folders of the chat's workspace |
| `#` | after a space or at the start | threads, projects, workflows, runs, worktrees, branches |

`$` opens only when what follows could be a name: `$5` (a digit) and `$PATH` (an upper-case word)
do not open it, and `$` and `#` menus close when nothing matches, so `$HOME`, `#123` or a heading
are typed through. The `@` menu no longer lists servers, workflows or runs; they moved to `$` and `#`.

## One canonical form

Every pick is a chip; its text, stored in the draft, the transcript and the person's bubble, is a
markdown link with a `zomfy:` URL:

`[<label>](zomfy://<kind>/<ref>)`

| Kind | Ref | Label |
|---|---|---|
| `skill` | the skill's name | the name |
| `mcp` | the server's name | the name |
| `file`, `folder` | the path from the chat's folder, `/` between parts | the file or folder name |
| `thread` | the session id | the title |
| `project` | the project's shown name | the name |
| `workflow`, `run` | the workflow or run id | the workflow's name |
| `worktree` | the workspace id | the worktree's name |
| `branch` | the branch name | the branch name |

Refs are percent-encoded except `/`; `[`, `]` and `\` in labels are escaped with `\`. It reads as a
link anywhere markdown is shown, carries its kind, and needs no agent to know it.

The older forms keep parsing everywhere (old messages, agents still writing them): `@path`,
`@file:`, `@mcp:`, `@project:`, `@thread:`, `@workflow:`, `@run:`, and a leading `/skill`.

## At send time, per agent

The transcript keeps the canonical text. What the agent is handed:

| Mention | Claude | Codex (app-server) | ACP agents |
|---|---|---|---|
| skill | the first becomes a leading `/name` (Claude expands one, at the start; not when the message already starts with a `/command`); others stay `` `name` `` with a line: follow the skill, its instructions at `<SKILL.md path>` | `$name` in the text, plus the app-server input item `{ type: "skill", name, path }` when the skill's SKILL.md is found | `/name` in the text |
| file, folder | `@path` (Claude Code reads it); `@"path"` when it has spaces | `` `path` `` as text | `` `path` `` as text, plus a `resource_link` block (`file://` URL, name) |
| connector | as before: `` `server` (MCP server) `` and a line to use its tools | same | same |
| `#` things | expanded by the daemon into context text, the same for every agent | same | same |

A skill's SKILL.md is found with the host's skill discovery (the chat's project and the homes).
No ACP agent advertises a skill block today; one that does can get it later without changing what
is stored.

## `#` things the agent reads

Threads, projects, workflows and runs as before (thread-and-project-mentions.md,
workflows-in-chat.md). New:

- worktree: `` `<name>` (worktree) `` and ``Worktree `<name>`: its folder on this host is `<path>`,
  on branch `<branch>`.`` (or `not on a branch`, or `is not on this host`).
- branch: `` `<branch>` (branch) `` and ``Branch `<branch>` is checked out in worktree `<name>` at
  `<path>`.`` or ``Branch `<branch>` is not checked out in any worktree of this project.``

The `#` menu lists the chat project's worktrees, and its branches: those checked out in a worktree
and the repository's other local branches.

## Agents write the same form

MENTION_HINT, in every chat's instructions, teaches the link form; the harness tools' `mention`
fields return it. An agent's reply draws `zomfy:` links as chips, and still draws the older
prefixed tokens; a bare `@word` stays text.

## The + menu

Each item shows its sigil at the right end of its row, quiet and monospace in one column, where a menu
shows a shortcut, so people learn them: Image…, File `@`, Skill `$`, Connector `$`, Thread `#`,
Terminal (the person moved them there from before the label, 2026-12-09). `#`Thread now inserts the thread's
mention (the daemon hands its id, last reply and read_session); a transcript snapshot is still made
by dragging the thread's tab in.

# Acceptance checks

- Unit tests: the canonical link's text and parsing (labels with brackets, paths with spaces), the
  old forms still parsing; the `$` trigger rules (`$5`, `$PATH`); the `#` and `$` menus' contents;
  the per-agent translation of skills and files for Claude, Codex and ACP; the codex input item;
  the worktree and branch expansion.
- On screen (preview): the + menu with sigils; the `$`, `@` and `#` menus; chips in the composer
  and the bubble.

# Out of scope

- Remote branches and tags under `#`.
- Pull requests under `#` (T3 Code's use of it).

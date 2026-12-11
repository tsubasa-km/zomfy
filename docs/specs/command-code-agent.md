---
type: Spec
title: Command Code as a chat agent
description: Command Code runs as a Zomfy chat and terminal agent over its ACP server, on native Windows and in WSL alike.
status: stable
x-zomfy-implementation: planned
tags: [chat, acp, daemon, desktop, agents]
sources:
  - id: cc-acp
    resource: "https://commandcode.ai/docs/acp"
    title: Command Code ACP support (`cmd acp`, modes, models and effort, MCP, sessions)
  - id: cc-windows
    resource: "https://commandcode.ai/docs/windows"
    title: Command Code on Windows (WSL recommended; the `cmdc` alias on native Windows, `command-code` everywhere)
  - id: cc-permissions
    resource: "https://commandcode.ai/docs/permissions"
    title: Command Code permission modes (`default`, `accept-edits`, `plan`, `yolo`, `dont-ask`; `auto-accept` and `bypass` are its ACP spellings)
  - id: cc-skills
    resource: "https://commandcode.ai/docs/skills"
    title: Command Code skill folders (`~/.commandcode/skills`, `.commandcode/skills`)
  - id: cc-npm
    resource: "npm registry `command-code` 1.96.1: bins `cmd`, `cmdc`, `commandcode`, `command-code`, all one entry point"
    title: The command-code npm package and its binary names
  - id: cc-probe
    resource: "Local probe of command-code 1.96.1 (2026-12-11): `--help` lists `cmd acp`; `acp --help` has no flags; an ACP `initialize` answers loadSession, session list/resume/close, MCP over HTTP and image prompts, and `session/new` refuses with an auth message until `cmd login` has run"
    title: Probe of the installed Command Code 1.96.1 over ACP stdio
generated: { by: "opencode/muse-ember-1.1", at: "2026-12-11T00:00:00Z" }
---

# Problem

Command Code is not among Zomfy's agents, so a person who uses it (its ACP server is a documented,
first-class way to drive it from an editor[^cc-acp]) cannot start a Command Code thread in Zomfy,
on a Windows host or a WSL host.

# Behavior

- **One agent, `command-code` ("Command Code")**, in the chat agent picker and the terminal
  catalog, with its bundled favicon. It is not guarded: the vendor documents ACP editors as a
  supported use[^cc-acp], so threads, automations, bots, workflows and agent switches may drive it
  like any other ACP agent.
- **The binary, per host.** The npm package installs four names for one program[^cc-npm]. On native
  Windows the daemon starts `cmdc` (bare `cmd` is `cmd.exe` there[^cc-windows]); elsewhere it
  starts `cmd`; `command-code` and `commandcode` are fallbacks on every platform. Showing as not
  installed names the spellings it looked for. The Settings command override still wins, and a
  terminal launches the full `command-code` name, which works in every shell on both hosts.
- **ACP the catalog way.** The daemon probes `--help` for an advertised `acp` subcommand[^cc-probe]
  and starts `<bin> acp` over stdio, as [Codex and ACP agents](codex-and-acp-parity.md) already
  follow the thread: Zomfy's instructions ride the first prompt, its harness MCP servers reach the
  session over ACP (Command Code takes HTTP, with the stdio bridge as fallback[^cc-probe]), and
  the model and effort options its session offers appear in the composer's pickers. One `cmd acp`
  process serves one project[^cc-acp]; Zomfy already runs one server process per chat.
- **Sign-in is the person's, once.** Like OpenCode, Command Code reuses an account signed in
  outside Zomfy: `cmd login` in a terminal on that host (`cmdc login` on native Windows), or a
  `COMMAND_CODE_API_KEY` set in Settings › Agents for the host.[^cc-acp] Unsigned, its
  `session/new` answers with an auth message[^cc-probe], which Zomfy reports as not signed in on
  this host. The agent's Settings page says this, and names its other opt-ins below.
- **Permission modes.** Zomfy's modes map to the mode names its ACP session reports, in the
  generic table's order: `default` → `default`, `acceptEdits` → `accept-edits`/`auto-accept`,
  `plan` → `plan`, `bypassPermissions` → `yolo`/`bypass`.[^cc-acp][^cc-permissions] `auto` has no
  Command Code counterpart (its `dont-ask` fails closed instead of reviewing), so it is not
  offered, and `dont-ask` itself stays reachable only in Command Code's own settings. A scheduled
  bot run still pins `plan`, which maps.
- **Command Code's own opt-ins stay the person's.** Plan updates over ACP need its todos mod,
  which is off by default (`cmd mods enable todos -g`, `cmdc` on native Windows); Settings names
  the command and Zomfy never edits the person's global mod settings for them.[^cc-acp] Its
  project MCP servers and hooks load only in a folder the person has trusted once in their own
  terminal; Zomfy's servers are the host's, not the project's, and arrive either way.[^cc-acp]
- **Skills.** Zomfy's skill discovery reads `~/.commandcode/skills` and a project's
  `.commandcode/skills`, owned by Command Code.[^cc-skills] Zomfy's bundled worktree skill is not
  linked into them (as with Gemini and Grok today); the parity instructions already reach its
  first prompt.
- **Import** follows the generic path: it is offered when the server lists and replays
  conversations (`session/list` + `session/load`), which its capabilities advertise[^cc-probe];
  listing them needs the same sign-in.

# Not in scope

Command Code's desktop app, cloud sessions and remote control (its own surfaces, not ACP);
turning its mods or trust on from Zomfy; linking Zomfy's bundled skills into its folders.

# Acceptance

- With `command-code` installed on a Windows host, the host's agent list resolves Command Code
  ready with the command `cmdc acp`; on a WSL/Linux host, `cmd acp`. Without it, the list shows
  not installed and names the spellings looked for.
- A Command Code chat in `acceptEdits` sets its session mode to `accept-edits`/`auto-accept`
  before its first prompt; `plan` sets `plan`; `bypassPermissions` sets `yolo`/`bypass`.
- Unsigned, a Command Code turn fails saying it is not signed in on this host.
- `bun run typecheck`, the daemon and desktop test suites, `bun run arch:check` and the OKF
  validator pass.

# Open questions

Listing and replaying its conversations (the Import dialog) and the exact mode spellings a live
session reports are checked against 1.96.1's capabilities and the vendor's ACP docs; a signed-in
run against a real Command Code account is left to the person.

[^cc-acp]: Command Code ACP support.
[^cc-windows]: Command Code on Windows.
[^cc-permissions]: Command Code permission modes.
[^cc-skills]: Command Code skill folders.
[^cc-npm]: The command-code npm package and its binary names.
[^cc-probe]: Probe of the installed Command Code 1.96.1 over ACP stdio.

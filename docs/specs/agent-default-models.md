---
type: Spec
title: Default models for Codex, OpenCode and Antigravity
description: The per-host default model and New thread model choice Command Code got now also cover Codex, OpenCode and Antigravity, from each agent's own probed model list.
status: stable
x-zomfy-implementation: in-progress
tags: [chat, acp, daemon, desktop, agents, settings]
sources:
  - id: cc-default-model
    resource: "command-code-default-model.md"
    title: Command Code's default model in Settings (the Command Code-only version of this behaviour)
  - id: oc-probe
    resource: "Local probe of opencode 2.1.4 (2026-12-11): an ACP `session/new` reports 470 models in its Model config option with current value opencode/muse-ember-1.1-free (its remembered model; opencode.json sets none), each option carrying only value and name; the list is the one OpenCode builds from its configured providers"
    title: Probe of the installed OpenCode 2.1.4 over ACP stdio
  - id: codex-catalog
    resource: "project-thread-catalog.ts and codex-app-server.ts in this repo: the daemon already probes Codex's model choices through a throwaway session for project thread defaults (hidden models filtered on App Server), with the session's current model as the effective default (the host's ~/.codex/config.toml model when set)"
    title: Codex's existing model catalog probe
  - id: agy-probe
    resource: "Local probe of antigravity 1.5.10 (2026-12-11): an ACP `session/new` reports one model (gemini-4-hydrogen) in its Model config option with the thinking level as a separate effort option; its unstable model list expands the same model at four thinking levels"
    title: Probe of the installed Antigravity 1.5.10 over ACP stdio
generated: { by: "opencode/muse-ember-1.1", at: "2026-12-11T00:00:00Z" }
---

# Problem

[Command Code's default model](command-code-default-model.md) generalized only to Command Code.
Codex threads start on Codex's configured model and OpenCode threads on OpenCode's remembered
model, with no host-level Zomfy setting to choose otherwise, and the New thread tab offers no
model choice for either before the thread starts (Codex only when the project has thread
defaults). OpenCode's list is also the largest (470 models[^oc-probe]), and the person narrows
it in OpenCode's own config (enabled/disabled providers, custom providers), which Zomfy's picker
should reflect rather than showing a second, divergent list.

# Behavior

- **Settings gains the same Default model picker for Codex, OpenCode and Antigravity**
  (per host, stored in the same launch settings as Command Code's). The picker is shown when
  the daemon probed a model list for the agent on that host; otherwise the section is
  unchanged. Antigravity reports a single model with the thinking level as a separate effort
  option[^agy-probe], so its picker lists that model (and its Default entry), and the thinking
  level stays the per-thread effort choice it already is in an open thread.
- **Each list is the agent's own session list.** The daemon probes the agent the way a chat
  session would report it, through a throwaway session that sends no prompt (the probe project
  thread defaults already use for Codex[^codex-catalog]): Codex's reported choices with hidden
  models already filtered by its adapter/App Server, and OpenCode's ACP Model options, which
  OpenCode builds from its configured providers — so a narrowed OpenCode config shows a narrowed
  list here too[^oc-probe]. Probes are cached until the section's Reload, like the other agent
  probes. The preselection is the probe session's current model: Codex's configured model,
  OpenCode's remembered model, Command Code's effective default as already built.
- **The New thread tab offers the choice before starting, like Claude's.** With Codex, OpenCode,
  Antigravity or Command Code selected and no project thread defaults in play, the agent menu shows the
  probed list with a Default entry (the Settings choice if set, else the agent's effective
  default). A pick is remembered per agent for the next new thread, separately from Claude's
  pick and from each other agent's. Codex projects with thread defaults keep their existing
  defaults fields, which take precedence in the menu.
- **Starting precedence is unchanged in shape:** an explicit pick for the thread (draft menu or
  composer), then project thread defaults (Claude/Codex), then the host Settings default, then
  the agent's own default. The daemon applies the winning model through the same
  initial-model-options path Codex project defaults already use, and skips the application when
  it equals what the session would start on anyway. Effort stays a per-thread/project choice
  picked after the session reports it (except Codex project defaults, unchanged).
- **What it does not do:** write the agent's own config (`~/.codex/config.toml`,
  `opencode.json`) — the stored choice is Zomfy's, applied at thread start; parse
  `opencode models` output — the ACP list is the same registry the in-thread picker uses; or
  filter any agent's list beyond what the agent itself reports.

# Acceptance

- Settings › Agents shows a Default model picker for Codex, OpenCode and Antigravity on a host
  where they are installed, preselected with each agent's effective default, and picking a
  model stores it per host (verified on screen in a preview).
- The New thread tab with Codex, OpenCode or Antigravity selected offers the probed list with
  the default preselected; picking another model starts the thread on it (verified on screen
  in a preview for at least one of them), and the pick is remembered for that agent only.
- A narrowed OpenCode config (e.g. a disabled provider) shows a correspondingly narrowed list
  in Settings and the draft picker (verified by probe or preview against a narrowed config).
- With an agent missing or its probe failing, its section and draft menu behave as today (no
  picker, no error).
- typecheck, daemon tests (catalog probe parsing/caching, launch gate, thread-start precedence),
  desktop tests, and `arch:check` pass with no new violations. OKF validates.

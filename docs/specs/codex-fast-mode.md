---
type: Spec
title: Pick Codex's Fast mode in Zomfy
description: A Codex chat can run at the model's Fast service tier, chosen in the open thread's model menu and before a new thread's first message (Off by default), over ACP and Direct alike.
status: draft
x-zomfy-implementation: planned
tags: [chat, codex, daemon, desktop, composer]
sources:
  - id: request
    resource: Feature request in the Zomfy development conversation on 2026-12-12
    title: Choose Codex's Fast mode from Zomfy, in new and existing threads, off by default
  - id: codex-acp
    resource: "@agentclientprotocol/codex-acp 2.12.0, src/FastModeConfig.ts (the `fast-mode` config option, category `speed`, values on/off; shown only for models whose additionalSpeedTiers include `fast`)"
    title: codex-acp's Fast mode option
  - id: app-server
    resource: "`codex app-server generate-ts --experimental` from codex-cli 0.175.0 (Model.serviceTiers/defaultServiceTier, ThreadStartParams/TurnStartParams/ThreadResumeParams.serviceTier)"
    title: Codex App Server service tiers
generated: { by: "opencode/muse-ember-1.1", at: "2026-12-12T09:59:00Z" }
---

# Problem

Codex can run a turn at a faster service tier (Fast: priority processing at higher usage).
[^request] Over ACP, codex-acp already reports a `fast-mode` choice, but Zomfy shows it as a bare
Off/On chip outside the model menu.[^codex-acp] Over a Direct (App Server) connection Zomfy
reports no Fast choice at all and never sends a service tier.[^app-server] A new Codex thread
cannot choose Fast before its first message, so its first turns always run at the standard tier.

# Behavior

- Fast is one per-chat Codex choice, **Off** or **On**, carried as the agent's `fast-mode` option
  (category `speed`) so both connections behave the same. Over ACP it is codex-acp's own option.
  Over Direct, Zomfy's adapter reports the same option when the selected model offers a Fast tier
  in its App Server `serviceTiers`, and sends that tier's id as `serviceTier` on `turn/start`
  (the tier id is the model's, never a hardcoded string).[^app-server]
- Only a model that offers a Fast tier shows the choice. Switching to a model without one turns
  Fast off for the chat.
- **Existing thread:** the choice sits with model and effort in the agent-and-model menu, as a
  "Fast mode" row with Off/On, and the menu trigger names Fast while it is on. Picking it applies
  from the next turn: Direct sends the tier (or an explicit null for Off) on `turn/start`; a chat
  the person never touched sends nothing, so Codex's own configured tier stands. Over ACP the
  config option is set like every other agent option.
- **New thread:** Off unless chosen. The New thread tab shows a Fast chip for Codex (remembered
  like its other picks); where [project thread defaults](project-thread-defaults.md) apply, the
  starting-options editor and Project Settings show a Fast mode field instead. The choice is
  applied before the first prompt, like model and effort. Asking for On with a model that has no
  Fast tier fails the start, as an unavailable effort does.
- The starting choice rides `ThreadModelOptions.fastMode` (the option's `on`/`off`, null for the
  agent's default), saved per project and agent with model and effort. The choice survives daemon
  restarts and ACP/Direct switches through the saved agent options, as model and effort do.
- Claude chats never show it; bots, workflow steps and automations keep their existing sources
  of starting options.

# Out of scope

- Service tiers other than Fast (flex and the like), and changing Codex's own configured tier.
- Remembering Fast per model; the choice is per chat.

# Acceptance

- Daemon tests: a Direct model with a Fast tier reports the option, On sends its tier id on
  `turn/start`, Off sends null, a model without one reports no option and sends no tier; starting
  options apply `fastMode` over ACP and Direct and refuse On for a model without Fast.
- Desktop tests: the starting-options availability check and the project-defaults save cover
  `fastMode` (a Fast-only default is kept).
- In the preview, an open Codex thread's model menu shows the Fast mode row for both
  connections, the trigger names Fast while on, and the New thread tab's chip starts a thread
  with Fast on.

# Open questions

None.

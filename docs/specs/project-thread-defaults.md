---
type: Spec
title: Project defaults for new threads
description: Project Settings picks the model and effort for each host's new Claude and Codex threads, starting with the first message.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, projects, chat]
sources:
  - id: request
    resource: The person's approved project defaults plan in the Zomfy development conversation on 2026-12-04
    title: Project defaults for Claude and Codex
generated: { by: "codex/gpt-6", at: "2026-12-04T01:47:11Z" }
---

A project can start its regular new threads with a preferred model and effort on the host that
runs them. Project Settings shows that host and lets the person edit Claude and Codex independently.
Model and effort are optional. Each unset field uses the agent's own default, subject to the
selected model's available levels. This applies to the first message from the New thread screen
and to an empty thread opened from a workspace or pane.[^request]

# Behavior

- The daemon owns the settings for its project location. Worktrees read the same project settings
  as the main checkout. Each host in a [project with several locations](projects-across-hosts.md)
  keeps its own values and model catalog.
- New thread shows the starting model and effort in the [composer's model button](composer-effort.md).
  A choice for the draft takes priority over its project defaults and lasts until sending or switching
  the project, host or agent. The picker distinguishes resetting to project values from choosing
  the agent's defaults. A project with neither field set follows the usual starting behavior,
  including Claude's remembered New thread choice.
- The daemon applies the resolved choices before the first prompt and keeps them in the session.
  Project edits apply to future threads. Existing threads, forks, imports, agent handoffs, helper
  threads, bots, workflow steps and automations keep their existing sources of options.
- The settings editor offers the host agent's model and effort choices. Choosing a different model
  starts with that model's default effort. If a configured model or effort becomes unavailable,
  show its saved value and let the person choose another value or continue with the agent's defaults. A Claude
  model incompatible with the selected Auto permission mode asks for another model or mode.
- The editor follows the [Project Settings save behavior](save-buttons.md). Loading and catalog
  failures are local to the affected agent. Catalog discovery sends no model prompt and creates no
  Zomfy thread. Codex uses the host's selected [connection](codex-app-server.md).

# Acceptance

- A project's Claude and Codex choices survive a restart and apply to the first prompt. Codex
  sets the model before selecting an effort, in both ACP and Direct.
- Switching project, host or agent refreshes the draft's defaults. An explicit agent-default
  choice overrides a saved project choice for one thread. Sending with Shift resets the choice
  for the next thread.
- Project Settings and the composer agree on valid options, preserve saved values on a catalog
  error, and show a way to resolve incompatible settings before a model prompt is sent.
- In the desktop preview, inspect editing, saving, resetting, switching projects, and the value on
  the new thread's composer. Run the daemon and desktop checks.

[^request]: Project defaults for Claude and Codex.

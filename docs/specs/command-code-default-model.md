---
type: Spec
title: Command Code's default model in Settings
description: Settings can pick the model new Command Code threads start on, per host, preselected with Command Code's own effective default.
status: stable
x-zomfy-implementation: in-progress
tags: [chat, acp, daemon, desktop, agents, settings]
sources:
  - id: cc-acp
    resource: "https://commandcode.ai/docs/acp"
    title: Command Code ACP support (model picker is the full catalog; a plan-excluded model is refused at request time)
  - id: cc-models
    resource: "https://commandcode.ai/docs/reference/cli/models"
    title: Available models (`cmd --list-models` rows; the catalog default is deepseek/deepseek-v4.1-flash; ids match case-insensitively)
  - id: cc-probe
    resource: "Local probe of command-code 1.96.1 (2026-12-11): `--list-models` prints 115 models grouped by vendor with `(default)` on deepseek/deepseek-v4.1-flash and works signed out; `config get model` prints the effective value (the user's configured model, else the catalog default); ACP `session/new` returns 113 models with `currentModelId` equal to that effective default and no entitlement fields on any entry"
    title: Probe of the installed Command Code 1.96.1 model surfaces
  - id: cc-entitlement
    resource: "Local probe of command-code 1.96.1 (2026-12-11): its catalog cache (~/.commandcode/cache/model-catalog) carries a per-model minimumPlan, but whether the account may use a model also depends on the account's plan and credits, which the CLI fetches from its usage API; no CLI output (ACP, --list-models, config, status, whoami) exposes them"
    title: Where Command Code keeps plan entitlement, and what it does not expose
generated: { by: "opencode/muse-ember-1.1", at: "2026-12-11T00:00:00Z" }
---

# Problem

A Command Code thread in Zomfy starts on whatever model Command Code itself defaults to on that
host. There is no way to say once, in Settings, "Command Code threads here start on this model":
the person's choice has to be remade in every thread's composer, and a new thread opened from
anywhere else (an automation, a bot, a workflow) silently gets Command Code's default instead.

# Behavior

- **A Default model setting for Command Code, per host.** Settings › Agents gains a model picker
  in the Command Code section, stored with the host's other launch settings
  (`chat-agents.json`), so the choice is the host's, like its command and environment. No other
  agent gains this setting: Claude and Codex keep their project thread defaults, and the other
  ACP agents keep starting on their own defaults.
- **The list is Command Code's own.** The daemon runs the resolved binary's `--list-models` on
  that host (the custom-command override's program included) and parses the rows: model id,
  display name from the description's start, and the catalog `(default)` marker. It is the same
  registry the ACP picker and the docs tables are generated from[^cc-models], it runs signed
  out[^cc-probe], and on WSL it runs under `cmd` exactly as the ACP server does, so both hosts
  get the list. The daemon caches it like its `--help` probes; the section's Reload refreshes it.
  A host without the binary shows no picker, only the existing not-installed detail.
- **The preselection is Command Code's effective default.** The daemon also runs
  `config get model`, which prints the configured model when one is set and the catalog default
  otherwise[^cc-probe]; the value is matched case-insensitively against the list (ids match that
  way in Command Code[^cc-models]) and that model is shown selected. Leaving the setting
  untouched stores nothing: new threads then start on Command Code's own default, following it
  if the person later changes their Command Code config. Picking a model stores it, and picking
  the preselected one stores it too, fixing the thread default in Zomfy.
- **New threads start on the stored choice.** A Command Code thread created in Zomfy applies the
  host's stored default at session start through the same initial-model-options path Codex
  project defaults use, unless the person already chose a model for that thread. Effort is
  untouched: only the model is a host default. A thread resumed later keeps the model it was
  created with, as its ACP session already does.
- **Choosing at thread creation, like Claude.** The New thread tab's agent menu offers Command
  Code's models before the thread starts, from the same daemon-probed list, with a Default entry
  naming the model that choice means (the host's stored default if one is set, else Command
  Code's effective default). A pick is remembered for the next new Command Code thread separately
  from Claude's model pick, and is sent as the thread's starting model options; the daemon
  applies it over the host default, and an explicit thread pick still wins over both. Effort is
  not offered before the thread starts (it depends on the model Command Code's session reports),
  exactly as the pick after starting already works.
- **Locked models are not hidden.** Neither ACP nor `--list-models` carries per-account
  entitlement[^cc-probe][^cc-entitlement], and Command Code documents the picker as the full
  catalog, with a plan-excluded model refused when the request is sent[^cc-acp]. Zomfy therefore
  lists every model and shows Command Code's refusal in the thread when one is picked. (The
  person's request asked for hiding them "if possible"; it is not, through any surface the CLI
  exposes.) What Zomfy does not do: call Command Code's private usage API with the person's
  credentials, or copy its plan tables into the daemon.

# Acceptance

- Settings › Agents › Command Code on a host with Command Code installed shows a Default model
  picker whose options are the `--list-models` rows and whose initial selection is the effective
  default from `config get model` (verified on screen in a preview against the real binary).
- Picking a model stores it per host (verified on screen in a preview: the choice lands in the
  preview host's `chat-agents.json`); a new Command Code thread then starts on it through the
  same initial-model-options path Codex project defaults use, whose decision logic (stored id
  canonicalized against the list, skipped when it is the effective default) is unit-tested, and
  whose `set_config_option` application was verified against the real ACP server.
- Clearing the choice (back to the detected default entry) stores nothing, so the thread follows
  Command Code's own default again.
- An explicit model chosen for a thread still wins over the host default.
- With no binary on the host, the section shows the existing not-installed detail and no picker.
- The New thread tab with Command Code selected offers the same model list before starting,
  preselected with the host default; picking another model starts the thread on it (verified on
  screen in a preview), and the pick is remembered for the next Command Code thread without
  disturbing Claude's remembered model.
- typecheck, daemon tests (list parsing, default resolution, launch save/load, thread start),
  desktop tests, and `arch:check` pass with no new violations.

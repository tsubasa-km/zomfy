---
type: Research
title: "Measurements of the daemon, protocol, relay and mobile app (as-is)"
description: "Import-graph, cycle, hotspot and change-coupling numbers for packages/daemon, packages/protocol, apps/relay, packages/relay-contract and apps/mobile, with the cross-package coupling to the desktop app and what could not be measured."
status: draft
tags: [architecture, refactoring, measurements, daemon, protocol, relay, mobile]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
sources:
  - { id: import-graph, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/import-graph.ts", title: "Import graph script (fan-in, fan-out, cycles, folder edges)" }
  - { id: hotspots, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/hotspots.ts", title: "Hotspot and change-coupling script (git log)" }
  - { id: components, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/daemon-components.ts", title: "Daemon component grouping and component edges" }
---

# Measurements (as-is, 2026-12-03)

All numbers come from the scripts in `scripts/arch/` run on commit `0424327` (v0.2.70). Re-run them
to refresh this page:

```bash
for p in packages/daemon packages/protocol apps/relay packages/relay-contract apps/mobile apps/desktop; do
  bun scripts/arch/import-graph.ts $p; done
bun scripts/arch/hotspots.ts --top 40                      # whole repo, cross-package pairs
bun scripts/arch/hotspots.ts packages/daemon --top 25      # one package
bun scripts/arch/daemon-components.ts
bun scripts/arch/protocol-catalogue.ts
```

Rules of the count: non-test TypeScript only (`*.test.ts`, `*.fixture.ts`, `*.scenario.ts`,
`fixtures/` are left out); translation files are left out of churn; an edge is "type-only" when
every import between the two files is `import type` or `{ type … }`; "load-time cycles" ignore
type-only and dynamic `import()` edges. The repository's first commit is 2026-10-21, so the 60-day
window and "all time" are the same history (815 non-merge commits); both columns are kept so the
script stays useful later.

## Size and shape per package

| Package | Modules | Lines | Internal edges (type-only) | Imports of `@zomfy/*` | Cycles, all edges (largest) | Load-time cycles (largest) |
|---|---|---|---|---|---|---|
| `packages/daemon` | 187 | 31,711 | 580 (91) | 149 (133 protocol, 16 relay-contract) | 2 (6) | 1 (2) |
| `packages/protocol` | 41 | 6,526 | 73 (27) | 0 | 3 (4) | 0 |
| `apps/relay` | 41 | 8,473 | 121 (18) | 0 (contract is a vendored copy) | 1 (16) | 0 |
| `packages/relay-contract` | 18 | 1,821 | 45 (1) | 0 | 0 | 0 |
| `apps/mobile` (`src`, `app`) | 34 | 4,546 | 104 (17) | 21 (protocol) | 0 | 0 |
| `apps/desktop` (for reference; mapped separately) | 627 | 88,740 | 3,154 | 267 (protocol) | 4 | 2 |

The daemon count is 187 non-test modules (194 before fixtures and the one scenario file were left
out). The research note (`docs/research/refactoring-approach.md`) counts 195 files, which includes those helpers.

## Top fan-in (files that import the module)

### Daemon

| Module | Fan-in | Value fan-in | Fan-out | Lines |
|---|---|---|---|---|
| `packages/daemon/src/log.ts` | 62 | 62 | 0 | 11 |
| `packages/daemon/src/handlers/handler-context.ts` | 32 | 0 | 10 | 102 |
| `packages/daemon/src/harness-home.ts` | 31 | 31 | 0 | 165 |
| `packages/daemon/src/git-cli.ts` | 28 | 28 | 1 | 80 |
| `packages/daemon/src/session-registry.ts` | 17 | 8 | 4 | 340 |
| `packages/daemon/src/chat-agent-launch-specs.ts` | 13 | 13 | 6 | 271 |
| `packages/daemon/src/user-environment.ts` | 13 | 13 | 1 | 329 |
| `packages/daemon/src/claude-executable.ts` | 11 | 11 | 2 | 108 |
| `packages/daemon/src/workspace-manager.ts` | 11 | 5 | 10 | 691 |
| `packages/daemon/src/chat-agent-launch-settings.ts` | 9 | 9 | 2 | 92 |

`handler-context.ts` is imported by 32 files but only for its types (value fan-in 0): it is the
shape of the service bag every handler receives (see [daemon-components.md](daemon-components.md)).

### Protocol, relay, mobile

| Module | Fan-in | Note |
|---|---|---|
| `packages/protocol/src/index.ts` | 133 daemon files, 267 desktop files, 21 mobile files import `@zomfy/protocol` | every import lands on this barrel; inside the package nothing imports it |
| `packages/protocol/src/chat-agents.ts` | 9 | inside protocol |
| `packages/protocol/src/sessions.ts` | 7 | inside protocol |
| `apps/relay/src/contract/index.ts` | 16 | the vendored contract |
| `apps/relay/src/sources/common.ts` | 13 | shared by every chat source (Discord, Slack, GitHub, Linear, webhooks) |
| `apps/mobile/src/ui/i18n.ts` | 11 | |
| `apps/mobile/src/lib/host-connection.ts` | 8 | the phone's one link to a host (404 lines) |

## Top fan-out (internal modules a file imports)

| Module | Fan-out | Value fan-out | Lines |
|---|---|---|---|
| `packages/daemon/src/harness-agent.ts` | 80 (+ ACP SDK, protocol) | 76 | 1,249 |
| `packages/daemon/src/handlers/session-handlers.ts` | 17 | 16 | 388 |
| `packages/daemon/src/handlers/workspace-handlers.ts` | 15 | 14 | 218 |
| `packages/daemon/src/workflow-engine.ts` | 13 | 8 | 1,294 |
| `packages/daemon/src/handlers/hosting-handlers.ts` | 12 | 11 | 250 |
| `packages/daemon/src/claude-turn.ts` | 11 | 11 | 1,113 |
| `packages/daemon/src/handlers/bot-handlers.ts` | 11 | 9 | 220 |
| `packages/daemon/src/main.ts` | 11 | 11 | 52 |
| `apps/relay/src/hub.ts` | 11 | 11 | 826 |
| `packages/protocol/src/index.ts` | 40 (every other protocol file) | 40 | 149 |
| `apps/mobile/src/lib/host-connection.ts` | 7 | 5 | 404 |

`harness-agent.ts` imports 80 of the daemon's other 186 modules (43%). The next largest is 17.

## Cycles (strongly connected components), with members

| # | Package | Members | Kind |
|---|---|---|---|
| 1 | daemon | `acp-agent-history.ts`, `acp-agent-session.ts`, `acp-agent-sessions.ts`, `agent-conversations.ts`, `codex-history.ts`, `handlers/handler-context.ts` | type-level only: closed by `agent-conversations.ts → handlers/handler-context.ts` (type) and `handler-context.ts → acp-agent-sessions.ts` (type) |
| 2 | daemon | `bot-deliveries.ts`, `bot-prompts.ts` | **load-time** (value imports both ways) |
| 3 | protocol | `workflow-access.ts`, `workflow-experiments.ts`, `workflow-scorecard.ts`, `workflows.ts` | type-level only |
| 4 | protocol | `sessions.ts`, `turn-recovery.ts` | type-level only |
| 5 | protocol | `ssh-connections.ts`, `terminals.ts` | type-level only |
| 6 | relay | 16 modules: `discord-gateway.ts`, `discord/api.ts`, `discord/source.ts`, `env.ts`, `github/api.ts`, `github/source.ts`, `hub.ts`, `linear/api.ts`, `linear/source.ts`, `slack/api.ts`, `slack/format.ts`, `slack/source.ts`, `sources/common.ts`, `sources/triggers.ts`, `webhooks/signatures.ts`, `webhooks/source.ts` | type-level only (through `env.ts` and `hub.ts` types) |

Component level (daemon grouped into 17 components, [daemon-components.md](daemon-components.md)):
over value imports **all 17 components form one strongly connected component**. One value edge,
`remote-gateway.ts → websocket-server.ts` (for the constant `MAX_INCOMING_FRAME_BYTES`), lets
everything reach the composition root; without it, 12 components still form one cycle through the
agent adapters, agent launch and sessions (listed in daemon-components.md).

## Top hotspots (commits in 60 days × lines)

### Daemon, protocol, relay, mobile

| File | Commits | Lines | Score |
|---|---|---|---|
| `packages/daemon/src/harness-agent.ts` | 97 | 1,249 | 121,153 |
| `packages/daemon/src/claude-turn.ts` | 41 | 1,113 | 45,633 |
| `packages/daemon/src/workflow-engine.ts` | 33 | 1,294 | 42,702 |
| `packages/daemon/src/workspace-manager.ts` | 26 | 691 | 17,966 |
| `packages/protocol/src/manager.ts` | 24 | 640 | 15,360 |
| `packages/protocol/src/sessions.ts` | 35 | 404 | 14,140 |
| `packages/daemon/src/acp-agent-session.ts` | 20 | 688 | 13,760 |
| `packages/protocol/src/workflows.ts` | 24 | 456 | 10,944 |
| `packages/daemon/src/handlers/session-handlers.ts` | 26 | 388 | 10,088 |
| `packages/daemon/src/session-registry.ts` | 27 | 340 | 9,180 |
| `packages/protocol/src/workspaces.ts` | 18 | 460 | 8,280 |
| `apps/relay/src/hub.ts` | 9 | 826 | 7,434 |
| `packages/daemon/src/terminal-manager.ts` | 14 | 499 | 6,986 |
| `packages/protocol/src/index.ts` | 41 | 149 | 6,109 |
| `packages/daemon/src/chat-agent-launch-specs.ts` | 13 | 271 | 3,523 |
| `packages/daemon/src/codex-app-server.ts` | 8 | 367 | 2,936 |
| `packages/daemon/src/handlers/workspace-handlers.ts` | 13 | 218 | 2,834 |
| `apps/relay/src/discord/source.ts` | 3 | 857 | 2,571 |
| `packages/daemon/src/connector-client.ts` | 6 | 419 | 2,514 |
| `packages/daemon/src/handlers/handler-context.ts` | 18 | 102 | 1,836 |
| `packages/relay-contract/src/fixtures.ts` | 5 | 277 | 1,385 |
| `apps/mobile/src/lib/host-connection.ts` | 3 | 404 | 1,212 |

Whole repository, for scale: `harness-agent.ts` (121,153) is first, ahead of the desktop's
`session-store.ts` (73 commits, 1,161 lines, 84,753) and `daemon-connection.ts` (52, 830, 43,160).

`protocol/src/index.ts` has 149 lines but 41 commits, the most changed protocol file: a new area is
registered in four places in it (an `import`, `export *`, a spread into `HARNESS_METHODS`, and an
`extends` in `HarnessRequests`).

## Top change-coupled pairs

Pairs of files committed together in at least 5 non-merge commits (7 commits touching more than 30
code files were left out). Degree = shared commits / average commits of the two files. The number
after each file is its own commit count.

| File A | File B | Shared | Degree |
|---|---|---|---|
| `packages/daemon/src/harness-agent.ts` (97) | `packages/protocol/src/index.ts` (41) | 25 | 36% |
| `packages/daemon/src/claude-turn.ts` (41) | `packages/daemon/src/harness-agent.ts` (97) | 24 | 35% |
| `packages/daemon/src/workflow-engine.ts` (33) | `packages/protocol/src/workflows.ts` (24) | 22 | 77% |
| `apps/desktop/src/daemon-connection.ts` (52) | `apps/desktop/src/session-store.ts` (73) | 20 | 32% |
| `packages/daemon/src/handlers/session-handlers.ts` (26) | `packages/daemon/src/harness-agent.ts` (97) | 17 | 28% |
| `packages/daemon/src/harness-agent.ts` (97) | `packages/daemon/src/session-registry.ts` (27) | 17 | 27% |
| `apps/desktop/src/session-store.ts` (73) | `packages/daemon/src/harness-agent.ts` (97) | 17 | 20% |
| `packages/daemon/src/handlers/handler-context.ts` (18) | `packages/daemon/src/harness-agent.ts` (97) | 16 | 28% |
| `apps/desktop/src/daemon-connection.ts` (52) | `packages/daemon/src/harness-agent.ts` (97) | 16 | 21% |
| `packages/daemon/src/harness-agent.ts` (97) | `packages/protocol/src/sessions.ts` (35) | 15 | 23% |
| `packages/daemon/src/handlers/session-handlers.ts` (26) | `packages/protocol/src/sessions.ts` (35) | 13 | 43% |
| `packages/daemon/src/session-registry.ts` (27) | `packages/protocol/src/sessions.ts` (35) | 13 | 42% |
| `packages/daemon/src/acp-agent-session.ts` (20) | `packages/daemon/src/harness-agent.ts` (97) | 13 | 22% |
| `packages/daemon/src/harness-agent.ts` (97) | `packages/daemon/src/workspace-manager.ts` (26) | 12 | 20% |
| `packages/daemon/src/harness-agent.ts` (97) | `packages/protocol/src/manager.ts` (24) | 12 | 20% |
| `packages/daemon/src/handlers/workspace-handlers.ts` (13) | `packages/daemon/src/workspace-manager.ts` (26) | 11 | 56% |

### Across packages

| File A | File B | Shared | Degree |
|---|---|---|---|
| `packages/daemon/src/workflow-engine.ts` | `packages/protocol/src/workflows.ts` | 22 | 77% |
| `apps/desktop/src/session-store.ts` | `packages/daemon/src/harness-agent.ts` | 17 | 20% |
| `apps/desktop/src/daemon-connection.ts` | `packages/daemon/src/harness-agent.ts` | 16 | 21% |
| `apps/desktop/src/components/workflows/WorkflowInspector.tsx` | `packages/protocol/src/workflows.ts` | 13 | 63% |
| `apps/desktop/src/components/workflows/WorkflowsPage.tsx` | `packages/protocol/src/workflows.ts` | 13 | 50% |
| `apps/desktop/src/components/workflows/WorkflowsPage.tsx` | `packages/daemon/src/workflow-engine.ts` | 12 | 39% |
| `apps/desktop/src/components/workflows/WorkflowInspector.tsx` | `packages/daemon/src/workflow-engine.ts` | 11 | 44% |
| `apps/desktop/src/components/workflows/WorkflowRunView.tsx` | `packages/daemon/src/workflow-engine.ts` | 11 | 43% |
| `apps/desktop/src/App.tsx` | `packages/daemon/src/harness-agent.ts` | 10 | 14% |
| `apps/desktop/src/components/ThreadView.tsx` | `packages/daemon/src/harness-agent.ts` | 9 | 12% |
| `apps/desktop/src/daemon-connection.ts` | `packages/daemon/src/handlers/session-handlers.ts` | 8 | 21% |
| `apps/desktop/src/components/ThreadView.tsx` | `packages/daemon/src/claude-turn.ts` | 8 | 18% |
| `apps/desktop/src/components/native-chat/NativeChatComposer.tsx` | `packages/daemon/src/harness-agent.ts` | 8 | 11% |
| `apps/desktop/src/session-store.ts` | `packages/daemon/src/claude-turn.ts` | 7 | 12% |
| `apps/desktop/src/components/settings/ChatAgentLaunchSettings.tsx` | `packages/daemon/src/chat-agent-launch-specs.ts` | 6 | 44% |
| `apps/desktop/src/chat-actions.ts` | `packages/daemon/src/handlers/session-handlers.ts` | 6 | 26% |

Sum of shared commits over coupled pairs, by package pair:

| Packages | Shared commits |
|---|---|
| `apps/desktop` ↔ `packages/daemon` | 236 |
| `packages/daemon` ↔ `packages/protocol` | 193 |
| `apps/desktop` ↔ `packages/protocol` | 132 |

No pair between `apps/relay`, `packages/relay-contract` or `apps/mobile` and another package
reaches 5 shared commits.

Reading: the workflow feature changes as one unit across three packages (engine, protocol types,
four desktop components at 39–77% degree); a desktop chat change (`ThreadView.tsx`,
`NativeChatComposer.tsx`, `session-store.ts`) usually also touches `harness-agent.ts` or
`claude-turn.ts`.

## What could not be measured

- **Complexity.** Lines stand in for complexity; no cyclomatic or cognitive complexity was computed
  (no parser dependency was added). One visible case: `prompt()` in `harness-agent.ts` spans lines
  608–938 (330 lines) in one function.
- **Renames.** History is read with `--no-renames`, so a file renamed during the six weeks
  (for example by `scripts/rename-to-zomfy.ts`) starts its count at the rename.
- **Runtime dependencies.** The graph shows imports. Dependencies passed at runtime (the
  `HandlerContext` service bag, `services.*` slots filled by handlers, callbacks handed to
  constructors in `harness-agent.ts`) and messages over the wire are not edges; the event catalogue
  covers the wire.
- **Generated or vendored code.** `apps/relay/src/contract/` is a copy of
  `packages/relay-contract/src` (18 files, `scripts/relay-vendor.ts`); it is counted in the relay.
- **Rust.** `apps/desktop/src-tauri` (the code that starts daemons on the host, in WSL and over SSH)
  is not in these graphs; churn counts include `.rs` files.
- **Test coverage** per component was not measured.
- **Import-parser limits.** The scanner reads static `import`/`export … from`, `import()` and
  `require()` with literal specifiers; a computed specifier would be missed. It reported 0
  unresolved specifiers in all six packages.

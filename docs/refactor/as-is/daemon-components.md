---
type: Research
title: "Daemon components (as-is)"
description: "The daemon's 187 non-test modules grouped into 17 components by what they do, with the measured dependencies between components, the cycles among them, and the modules everything reaches, such as harness-agent.ts with 80 internal imports."
status: draft
tags: [architecture, refactoring, c4, daemon, as-is]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
sources:
  - { id: components, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/daemon-components.ts", title: "Grouping rules and component edges" }
  - { id: import-graph, resource: "https://github.com/tsubasa-km/zomfy/blob/development/scripts/arch/import-graph.ts", title: "Import graph script" }
---

# Daemon components (as-is)

C4 level 3 for `packages/daemon`, commit `0424327`. The grouping is a reading of the code, not a
design: the rules are in `scripts/arch/daemon-components.ts` (`DAEMON_COMPONENTS`, first match
wins), so the numbers below can be re-run. Edge counts are file-to-file imports between two
components; "value" leaves out `import type`.

## The overview

```mermaid
flowchart TB
  classDef root fill:#fde2e2,stroke:#c0392b,stroke-width:3px
  classDef hub fill:#fff3cd,stroke:#b7950b
  classDef base fill:#eef2f7,stroke:#7f8c8d

  main["main.ts<br/>52 lines"]
  HA["harness-agent.ts<br/>1,249 lines · 80 imports · 97 commits<br/>12 local tools · prompt() 330 lines"]:::root
  ROOT["Composition root (5 files, 1,673 lines)<br/>websocket-server · connection-clients · ask-every-client"]
  H["Handlers (28 files, 2,039 lines)<br/>220 of 221 methods · handler-context.ts fan-in 32"]:::hub

  subgraph Agents["Agents"]
    CL["Claude adapter<br/>7 files, 1,850"]
    CX["Codex adapter<br/>4 files, 1,208"]
    ACP["ACP adapter<br/>3 files, 1,030"]
    AL["Agent launch & catalog<br/>11 files, 1,503"]
  end
  S["Sessions & turns<br/>20 files, 2,258"]
  M["Manager tools & split work<br/>11 files, 2,177"]
  W["Workspaces, worktrees & git<br/>27 files, 4,655"]
  HO["Hosting GitHub/GitLab<br/>12 files, 1,876"]
  T["Terminals & ports<br/>8 files, 1,013"]
  L["LSP<br/>5 files, 1,413"]
  WF["Workflows & automations<br/>9 files, 2,285"]
  B["Bots & connectors<br/>12 files, 2,610"]
  R["Remote, relay & phone<br/>7 files, 1,475"]
  ST["Settings, skills, plugins, secrets<br/>8 files, 1,387"]
  F["Foundations (10 files, 1,259)<br/>log.ts fan-in 62 · harness-home.ts 31 · git-cli.ts 28"]:::base

  main --> HA
  HA --- ROOT
  ROOT ==>|27| H
  ROOT ==>|16| S
  ROOT ==>|11| M
  ROOT -->|5| AL
  ROOT -->|5| R
  ROOT -->|4| CL
  ROOT -->|4| W
  H ==>|26| W
  H ==>|15| AL
  H ==>|12| HO
  H -->|9| S
  H -->|9| ST
  H -->|8| CL
  H -->|7| WF
  H -->|5| B
  R -.->|"1 · back edge"| ROOT
  B -.->|"2 type"| ROOT
  S -.->|"1 type"| H
  WF -.->|"2 type"| H
  AL -.->|"1 type"| H
  Agents --> F
  S --> F
  W -->|27| F
  WF -->|16| F
```

Thick arrows carry 10 or more value imports. Dotted arrows point back up to the composition root
or the handlers; together with the knot below they make all 17 components one strongly connected
component over value imports.

## The knot between domain components

Every pair below imports each other with value imports (file edges listed; on an arrow "a / b", a counts imports from the left node to the right one, b back). These are what keep
12 components in one cycle even without the back edge to the root.

```mermaid
flowchart LR
  classDef knot stroke:#c0392b,stroke-width:2px
  CL["Claude adapter"]:::knot
  CX["Codex adapter"]:::knot
  ACP["ACP adapter"]:::knot
  AL["Agent launch & catalog"]:::knot
  S["Sessions & turns"]:::knot
  W["Workspaces, worktrees & git"]:::knot
  WF["Workflows & automations"]:::knot
  ST["Settings, skills, plugins, secrets"]:::knot
  CL <-->|"4 / 3"| AL
  CL <-->|"3 / 4"| S
  CL <-->|"1 / 1"| WF
  ACP <-->|"4 / 1"| AL
  CX <-->|"2 / 1"| AL
  AL <-->|"1 / 4"| S
  AL <-->|"1 / 1"| W
  ST <-->|"1 / 1"| W
  ST <-->|"1 / 1"| S
  WF -->|1| B["Bots & connectors"] -->|2| R["Remote, relay & phone"]
  HO["Hosting"] -->|1| CL
  M["Manager tools"] -->|7| W
```

| Mutual pair | A → B | B → A |
|---|---|---|
| Claude adapter ↔ Agent launch & catalog | `claude-executable.ts → tui-agent-detection.ts`, `claude-turn.ts → prompt-cache-ttl.ts`, `claude-turn.ts → usage-limit.ts`, `claude-turn.ts → usage-limits.ts` | `agent-conversations.ts → claude-history.ts`, `chat-agent-launch-specs.ts → claude-executable.ts`, `usage-limits.ts → claude-executable.ts` |
| Claude adapter ↔ Sessions & turns | `claude-turn.ts → ask-user-question.ts`, `→ chat-attachment-files.ts`, `→ stopped-tool-calls.ts` | `session-move.ts → claude-conversation-move.ts`, `session-move.ts → claude-turn.ts`, `thread-title.ts → claude-executable.ts`, `thread-title.ts → claude-history.ts` |
| Claude adapter ↔ Workflows | `claude-turn.ts → cron-next.ts` | `workflow-suggestions.ts → claude-executable.ts` |
| ACP adapter ↔ Agent launch | `acp-agent-history.ts → agent-handoff.ts`, `→ chat-agent-launch-specs.ts`, `acp-agent-session.ts → chat-agent-launch-specs.ts`, `acp-agent-sessions.ts → agent-handoff.ts` | `agent-conversations.ts → acp-agent-history.ts` |
| Codex adapter ↔ Agent launch | `codex-history.ts → agent-handoff.ts`, `→ chat-agent-launch-settings.ts` | `agent-conversations.ts → codex-history.ts` |
| Agent launch ↔ Sessions & turns | `agent-handoff.ts → conversation-messages.ts` | `session-move.ts → agent-handoff.ts`, `→ chat-agent-launch-settings.ts`, `thread-title.ts → chat-agent-launch-settings.ts`, `→ chat-agent-launch-specs.ts` |
| Agent launch ↔ Workspaces | `agent-conversations.ts → workspace-manager.ts` | `legacy-home-retire.ts → chat-agent-launch-settings.ts` |
| Settings… ↔ Workspaces | `bundled-skills.ts → git-cli.ts` | `workspace-manager.ts → bundled-skills.ts` |
| Settings… ↔ Sessions & turns | `secret-service.ts → secret-redaction.ts` | `thread-title.ts → host-settings.ts` |
| Composition root ↔ Remote | `harness-agent.ts →` 5 files | `remote-gateway.ts → websocket-server.ts` (one constant, `MAX_INCOMING_FRAME_BYTES`) |

Reading: there is no layer below the agent adapters. Features that are not about Claude reach the
Claude adapter directly (`thread-title.ts`, `workflow-suggestions.ts`, `commit-message-generator.ts`,
`usage-limits.ts`), and the Claude Agent SDK itself is imported by 12 files in 7 components.
`agent-conversations.ts` reaches into all three adapters' history readers.

## File-level cycles inside the daemon

| Cycle | Members | Closing edges |
|---|---|---|
| Load-time | `bot-deliveries.ts` ↔ `bot-prompts.ts` | value imports both ways |
| Type-level | `acp-agent-history.ts`, `acp-agent-session.ts`, `acp-agent-sessions.ts`, `agent-conversations.ts`, `codex-history.ts`, `handlers/handler-context.ts` | `agent-conversations.ts → handlers/handler-context.ts` (type); `handler-context.ts → acp-agent-sessions.ts` (type) |

## Modules everything reaches

| Module | Measure | Why it matters |
|---|---|---|
| `harness-agent.ts` | 1,249 lines; imports 80 of 186 other modules (76 value); 97 commits (the most changed file in the repo); hotspot score 121,153 | `createHarnessAgent()` builds every service, wires them with callbacks, registers 26 handler groups plus remote devices, holds 12 local tools and the 330-line `prompt()`; co-changes with `protocol/src/index.ts` (25), `claude-turn.ts` (24), `session-handlers.ts` (17), `session-registry.ts` (17) and the desktop's `session-store.ts` (17) |
| `handlers/handler-context.ts` | fan-in 32, all type-only; 102 lines; 18 commits | The `HandlerContext` service bag: 22 fields (`workspaces`, `sessions`, `terminals`, `acpAgents`, `asks`, `runTurn`, `runStepTurn`, `broadcast`, `emit`, `moveSession`, `serveTool`, …) and a mutable `services` slot that handlers fill for each other |
| `log.ts` | fan-in 62 | Plain logger; harmless |
| `harness-home.ts` | fan-in 31 | Every store finds its file through it |
| `git-cli.ts` | fan-in 28 | Every git call |
| `session-registry.ts` | fan-in 17; 27 commits; co-changes with `protocol/src/sessions.ts` at 42% | Owner of session records and transcripts |
| `chat-agent-launch-specs.ts` | fan-in 13, fan-out 6 | Knows every agent's command line; reached from sessions, ACP, LSP, terminals |
| `workspace-manager.ts` | fan-in 11, fan-out 10; 691 lines; 26 commits | Projects, workspaces and worktrees; also imports `bundled-skills.ts` |

Ordering assumption inside the composition root: `harness-agent.ts` registers handlers in a fixed
list (lines 1147–1172). `registerAutomationHandlers` sets `services.automations`, which
`registerBotHandlers` reads at registration (`handlers/bot-handlers.ts:136`), so the automation
handlers must be registered first. `services.managerBotChat` (set by bot handlers) and
`services.workflowRun` (set by workflow handlers) are read later from `harness-agent.ts` itself
(lines 148, 567, 798).

## Component table

| Component | Files | Lines | Responsibility | Depends on (value imports) |
|---|---|---|---|---|
| Composition root | `main.ts`, `harness-agent.ts`, `websocket-server.ts`, `connection-clients.ts`, `ask-every-client.ts` | 1,673 | Starts the daemon, accepts client sockets, builds and wires every service, runs prompts, broadcasts notifications, asks every client for approvals | Handlers 27, Sessions & turns 16, Manager tools 11, Foundations 8, Agent launch 5, Remote 5, Claude 4, Workspaces 4, Settings 3, Terminals 2, ACP 1, Bots 1, Hosting 1 |
| Handlers | 27 `handlers/*-handlers.ts` + `handler-context.ts` | 2,039 | One `register*Handlers` per protocol area; `workspace-handlers.ts` handles 29 methods, `file-handlers.ts` 20, `session-handlers.ts` 20, `workflow-handlers.ts` 19 | Workspaces 26, Agent launch 15, Foundations 15, Hosting 12, Sessions 9, Settings 9, Claude 8, Workflows 7, Bots 5, Remote 2, Terminals 2, ACP 1, LSP 1, Manager 1 |
| Sessions & turns | `session-registry.ts`, `session-move.ts`, `session-activity.ts`, `thread-title.ts`, `thread-mentions.ts`, `turn-auto-resume.ts`, `turn-recovery.ts`, `held-wake-ups.ts`, `background-task-marks.ts`, `child-reports.ts`, `requester-consult.ts`, `ask-user-question.ts`, `conversation-messages.ts`, `stopped-tool-calls.ts`, `transcript-compaction.ts`, `chat-attachment-files.ts`, `mention-files.ts`, `mention-translation.ts`, `mcp-mentions.ts`, `secret-redaction.ts` | 2,258 | Session records and transcripts, moves between workspaces, titles, recovery and auto-resume, wake-ups, reports from child threads | Foundations 9, Agent launch 4, Claude 4, Settings 1, Workspaces 1 |
| Claude adapter | `claude-turn.ts`, `claude-control.ts`, `claude-catalog.ts`, `claude-history.ts`, `claude-executable.ts`, `claude-conversation-move.ts`, `live-claude-queries.ts` | 1,850 | Runs a Claude turn through the Agent SDK and maps it to ACP updates; reads Claude's own history | Foundations 6, Agent launch 4, Sessions 3, Settings 1, Workflows 1 |
| Codex adapter | `codex-app-server.ts`, `codex-app-server-rpc.ts`, `codex-app-server-events.ts`, `codex-history.ts` | 1,208 | Drives `codex app-server` and maps its events to ACP updates | Agent launch 2, Sessions 2, Foundations 1 |
| ACP adapter | `acp-agent-session.ts`, `acp-agent-sessions.ts`, `acp-agent-history.ts` | 1,030 | Spawns and drives ACP agents over stdio | Foundations 6, Agent launch 4, Codex 2, Manager tools 2, Sessions 1 |
| Agent launch & catalog | `chat-agent-launch-specs.ts`, `chat-agent-launch-settings.ts`, `chat-agent-updates.ts`, `tui-agent-detection.ts`, `tui-agent-launch.ts`, `agent-conversations.ts`, `agent-handoff.ts`, `cli-conversations.ts`, `usage-limit.ts`, `usage-limits.ts`, `prompt-cache-ttl.ts` | 1,503 | Which agents exist and how to start them; past conversations; handing a chat to another agent; usage limits | Foundations 10, Claude 3, ACP 1, Codex 1, Sessions 1, Workspaces 1 |
| Manager tools & split work | `manager-mcp-server.ts`, `manager-mcp-bridge.ts`, `manager-routing.ts`, `mcp-ready.ts`, `project-agent-tools.ts`, `terminal-agent-tools.ts`, `split-coordinator.ts`, `split-work.ts`, `split-store.ts`, `worktree-claims.ts`, `worktree-finish.ts` | 2,177 | The harness MCP tools agents call (sessions, terminals, worktrees), split work into helper worktrees, claim and finish worktrees | Workspaces 7, Foundations 6, Sessions 1, Terminals 1 |
| Workspaces, worktrees & git | `workspace-manager.ts`, 13 `workspace-*.ts`, `worktree-cleanup.ts`, `worktree-include.ts`, `worktree-naming.ts`, 6 `git-*.ts`, `repo-layout.ts`, `repo-bootstrap.ts`, `project-hooks.ts`, `project-catalog.ts`, `orca-import.ts`, `legacy-home-retire.ts` | 4,655 | Projects, workspaces (folders and worktrees), files, search, git status and history, cleanup | Foundations 27, Agent launch 1, Claude 1, Settings 1, Terminals 1 |
| Hosting (GitHub/GitLab) | `hosting-*.ts` (7), `github-hosting.ts`, `gitlab-hosting.ts`, `hosted-review-git.ts`, `project-accounts.ts`, `commit-message-generator.ts` | 1,876 | Accounts, reviews, checks and work items through gh / glab; commit messages | Foundations 6, Workspaces 6, Claude 1 |
| Terminals & ports | `terminal-manager.ts`, `terminal-osc.ts`, `terminal-path-links.ts`, `terminal-replay.ts`, `terminal-screen.ts`, `inline-terminal-store.ts`, `listening-ports.ts`, `quick-command-store.ts` | 1,013 | PTYs, replay, headless screens for agents, listening ports | Foundations 5, Agent launch 1 |
| LSP | `lsp-manager.ts`, `lsp-session.ts`, `lsp-server-catalog.ts`, `lsp-framing.ts`, `lsp-uris.ts` | 1,413 | Language servers for the editor | Foundations 7, Agent launch 2 |
| Workflows & automations | `workflow-engine.ts`, `workflow-experiments.ts`, `workflow-suggestions.ts`, `workflow-store.ts`, `workflow-run-store.ts`, `workflow-agent-store.ts`, `automation-service.ts`, `automation-store.ts`, `cron-next.ts` | 2,285 | Runs workflow graphs as agent steps; experiments; schedules | Foundations 16, Sessions 3, Agent launch 2, Workspaces 2, Bots 1, Claude 1 |
| Bots & connectors | 8 `bot-*.ts`, 4 `connector-*.ts` | 2,610 | Bot records, deliveries from the relay into chats, replies | Agent launch 2, Remote 2, Sessions 1 |
| Remote, relay & phone | `relay-link.ts`, `relay-channels.ts`, `relay-pairing.ts`, `phone-relay.ts`, `remote-gateway.ts`, `device-store.ts`, `ssh-connections.ts` | 1,475 | The one link to the relay, phone pairing and end-to-end channel, the gateway that serves phones like a socket | Foundations 5, Composition root 1 |
| Settings, skills, plugins, secrets | `host-settings.ts`, `bundled-skills.ts`, `skill-discovery.ts`, `plugin-store.ts`, `plugin-panel-server.ts`, `secret-service.ts`, `todo-store.ts`, `favicons.ts` | 1,387 | Per-host settings, skills shipped to agents, plugins, saved secrets, todos | Foundations 7, Hosting 1, Sessions 1, Workspaces 1 |
| Foundations | `log.ts`, `harness-home.ts`, `user-environment.ts`, `process-tree.ts`, `replace-file.ts`, `text-encodings.ts`, `folder-paths.ts`, `safe-remove.ts`, `host-trash.ts`, `step-path-guard.ts` | 1,259 | Logging, file locations, environment, safe file writes and removal | — (`step-path-guard.ts` imports the Claude Agent SDK's types) |

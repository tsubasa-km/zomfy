---
type: Research
title: "Zomfy's target structure (to-be, draft)"
description: "Phase 2 draft: the glossary, the bounded contexts and how they talk, the target daemon and desktop components, who owns each piece of state, and the dependency rules CI will enforce; each open choice links to a proposed decision."
status: draft
tags: [architecture, refactoring]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Zomfy's target structure (to-be, draft)

Phase 2 of the refactor ([approach](../../research/refactoring-approach.md)). Drafted from the
[as-is maps](../as-is/) at commit `0424327`. Nothing here is decided until the person accepts the
decisions it links to (`docs/decisions/refactor-*.md`, status `draft`). Where a decision is still open,
this page draws the recommended option.

What the as-is maps found, in one table (numbers from the maps):

| # | Problem | Evidence |
|---|---|---|
| P1 | One desktop store holds everything | `session-store.ts`: 1,161 lines, imported by 244 of 627 files, 69 exports, ~45 of them for one feature |
| P2 | Transcripts live in the session list | every streamed chunk replaces `sessions`; 13 files subscribe to it; 16 ms batching hides the cost |
| P3 | Daemon facts written from many places | session `status` 7 write sites in 3 files; terminals 9 in 4; workflow runs 6–7 writers; last write wins |
| P4 | No API layer between UI and daemon | 109 files import `harnessRequest` (63 components); `daemon-connection.ts` 830 lines, 12 responsibilities, in a 13-module cycle with 8 stores |
| P5 | The daemon's composition root does everything | `harness-agent.ts`: 1,249 lines, 80 imports, 97 commits, 12 tools and a 330-line `prompt()` |
| P6 | Handlers share a mutable service bag | `HandlerContext`: 22 fields, fan-in 32, `services` filled by handlers for each other, a hidden registration order |
| P7 | No layer under the agent adapters | Claude SDK imported by 12 files in 7 components; titles, workflow suggestions, commit messages reach the Claude adapter directly; 12 daemon components in one cycle |
| P8 | The protocol grows by editing one file in four places | 221 methods, 20 notifications; `protocol/src/index.ts` 149 lines, 41 commits; 10 unused items; one notification nobody handles |
| P9 | Same fact stored twice; derived state stored | 8 duplicated facts (front tab, split trees ×3, open page ×8 flags, seen, project identity ×3…); `columns`, translated titles stored |
| P10 | Three store mechanisms, 31 `localStorage` keys in 30 files | hand-written store, `createExternalStore` ×49, hand-wired `useSyncExternalStore` ×24 |
| P11 | Words mean two things | workspace (folder vs split pane), host, manager, helper, step, run, turn; session = chat = thread |

# 1. Glossary (proposed — [decision](../../decisions/refactor-vocabulary.md))

| Term | Means | Retire |
|---|---|---|
| **Thread** | One conversation with an agent, run by a daemon | "session" and "chat" for this thing in new code and UI (`Session*` types renamed over time) |
| **Turn** | One request and the agent's work on it; "the person's turn" stays as the UI's turn-taking state, named `TurnPhase` | — |
| **Project** | A folder (or set of repositories) the person works in, possibly on several hosts | — |
| **Worktree** | A git worktree of a project; **Folder** for a non-git place | `Workspace` as a code name for these |
| **Workspace** | A split area of the window (the person's word) | "pane", "tab group", "column" as separate names for the same area |
| **Host** | A machine running a daemon (local, WSL, SSH) | "host" for GitHub/GitLab — call that **Forge** (hosting account → forge account) |
| **Agent** | A coding agent product or a running one | "agent" for Zomfy's own ACP role — `harness-agent.ts` becomes the daemon's **app** |
| **Manager** | Only the manager agent role | `*-manager.ts` service classes → `*-service.ts` / `*-registry.ts` |
| **Helper** | A split-work helper thread in its own worktree | workflow "helper" → **step thread** |
| **Run** | A workflow or automation run | — |

# 2. Bounded contexts and the context map

Each context owns its words, its data and its module folder in both daemon and desktop. Arrows are the
only allowed dependencies (upstream → downstream means the downstream may import the upstream's public
API).

```mermaid
flowchart LR
  classDef core fill:#e8f0fe,stroke:#1a73e8
  classDef support fill:#f1f3f4,stroke:#5f6368
  classDef generic fill:#fef7e0,stroke:#b06000

  Threads["Threads & turns<br/>(thread records, transcripts, turn state, titles, recovery)"]:::core
  Agents["Agents<br/>(AgentPort + Claude / Codex / ACP adapters, catalog, launch, usage limits)"]:::core
  Projects["Projects & worktrees<br/>(projects, worktrees, files, git)"]:::core
  Layout["Layout (desktop only)<br/>(workspaces = split areas, tabs, drawer, windows)"]:::core
  Workflows["Workflows & automations"]:::support
  Orchestration["Orchestration<br/>(manager tools, split work, helpers)"]:::support
  Forge["Forge<br/>(GitHub / GitLab accounts, reviews, checks)"]:::support
  Terminals["Terminals & LSP"]:::support
  Remote["Remote<br/>(relay link, phone, bots, connectors)"]:::support
  Settings["Settings, skills, plugins, secrets"]:::generic
  Platform["Platform<br/>(log, paths, env, safe file ops, git-cli)"]:::generic

  Agents -->|AgentPort| Threads
  Projects --> Threads
  Threads --> Workflows
  Threads --> Orchestration
  Projects --> Orchestration
  Projects --> Forge
  Threads --> Remote
  Projects --> Terminals
  Settings --> Agents
  Platform --> Agents
  Platform --> Projects
  Platform --> Threads
```

Relationships:

- **Agents → Threads** through an anti-corruption layer: `AgentPort` (one interface: start, prompt,
  cancel, history, capabilities). Each agent's SDK or protocol lives only inside its adapter. Features
  that need "a model to write a title / commit message / suggestion" use a small `TextModel` port, not
  the Claude adapter.
- **Daemon ↔ clients**: `packages/protocol` is the published language. Desktop, phone and relay are
  customers; the daemon is the supplier. Changes go expand/contract
  ([decision](../../decisions/refactor-protocol.md)).
- **Remote** translates chat platforms and the relay into thread operations (anti-corruption layer).

# 3. Daemon, to-be (C4 component)

[Decision](../../decisions/refactor-daemon-structure.md). Ports and adapters per context; the
composition root only builds and wires.

```mermaid
flowchart TB
  classDef port fill:#e6f4ea,stroke:#137333
  main["main.ts"] --> app["app/compose.ts<br/>builds services, wires ports, registers handlers<br/>(no logic, no tools)"]
  app --> transport["transport/<br/>websocket server, clients, broadcast"]
  app --> handlers["contexts/*/handlers.ts<br/>one per context, typed deps, no shared bag"]

  subgraph contexts["contexts/"]
    threads["threads/<br/>registry, turns, titles, recovery, mentions"]
    agents["agents/<br/>catalog, launch, usage limits"]
    projects["projects/<br/>projects, worktrees, files, git"]
    workflows["workflows/"]
    orchestration["orchestration/<br/>harness tools (MCP), split work"]
    forge["forge/"]
    terminals["terminals/ & lsp/"]
    remote["remote/<br/>relay, phone, bots"]
    settings["settings/"]
  end

  AgentPort["AgentPort"]:::port
  TextModel["TextModel"]:::port
  threads --> AgentPort
  threads --> TextModel
  workflows --> threads
  orchestration --> threads
  orchestration --> projects

  subgraph adapters["adapters/"]
    claude["claude/ (Agent SDK only here)"]
    codex["codex/ (app-server only here)"]
    acp["acp/"]
    gitcli["git-cli"]
    gh["gh / glab"]
  end
  claude -.implements.-> AgentPort
  codex -.implements.-> AgentPort
  acp -.implements.-> AgentPort
  claude -.implements.-> TextModel
  projects --> gitcli
  forge --> gh
  contexts --> platform["platform/ (log, paths, env, fs)"]
```

- `harness-agent.ts` splits into `app/compose.ts` (wiring), `orchestration/harness-tools.ts` (the 12
  local tools) and `threads/prompt.ts` (the 330-line `prompt()`), by Extract Module steps.
- `HandlerContext` is replaced by each context's handler module taking the services it needs as
  explicit parameters; the `services` slot and the registration order go away.

# 4. Desktop, to-be (C4 component)

[Decision](../../decisions/refactor-desktop-structure.md). Feature folders by context, one public
`index.ts` each, a typed daemon API per feature, stores owned by one feature.

```mermaid
flowchart TB
  shell["app/ (App, routing of pages, command palette, shortcuts)"]
  subgraph features["features/"]
    threadsF["threads/<br/>ui · model (thread + transcript stores) · api"]
    composer["composer/"]
    layoutF["layout/<br/>workspaces, tabs, drawer, windows"]
    projectsF["projects/ (+ worktrees, hosts)"]
    editor["editor/ (+ files, LSP)"]
    scm["source-control/ (+ forge checks)"]
    workflowsF["workflows/ (+ automations)"]
    terminalsF["terminals/"]
    remoteF["remote/ (devices, bots)"]
    settingsF["settings/"]
  end
  shared["shared/<br/>ui kit, i18n, utils, store kit, persistence"]
  daemon["daemon/<br/>connection, request(), event bus"]

  shell --> features
  features --> shared
  features --> daemon
  composer --> threadsF
  layoutF --> threadsF
  layoutF --> projectsF
  editor --> projectsF
  scm --> projectsF
  workflowsF --> threadsF
  daemon -->|events| bus(("event bus"))
  bus --> threadsF
  bus --> projectsF
  bus --> workflowsF
  bus --> terminalsF
```

- `daemon/` only connects, sends requests and publishes incoming notifications on an event bus. It
  imports no store. Each feature's `model/` subscribes to the events it owns.
- Components never call `harnessRequest`; they call their feature's `api/` (typed functions).

# 5. Who owns each piece of state

[Decision](../../decisions/refactor-client-state.md). One owner per fact; everything else is a selector.

| State | Owner (to-be) | Written by | Today |
|---|---|---|---|
| Thread records (status, title, agent, host) | `threads/model/threads-store` | daemon events only; optimistic send goes through one `pendingSend` field | `session-store.sessions`, 7 status write sites in 3 files |
| Transcripts | `threads/model/transcript-store`, keyed by thread, appended per chunk | daemon events only | inside `sessions`; chunk replaces the list |
| Drafts, images, queued prompts | `composer/model` | the composer | `chat-store` + `prompt-queue` |
| Unread / seen | daemon `seenAt` (one source); "unread" is a selector | daemon | client `unread` + daemon `seenAt` |
| Projects, worktrees, hosts | `projects/model` | daemon events | `session-store` + `project-catalog-store` (3 shapes) |
| Terminals | `terminals/model` | daemon events | 9 write sites in 4 files |
| Workflow runs | `workflows/model/runs-store` | daemon events only | 6–7 writers |
| Split areas, tabs, front tab, drawer, pop-out windows | `layout/model` (one split tree) | layout actions | 3 split-tree models, front tab in two stores, `columns` stored |
| Which page is open | `app/` route state (one value) | navigation | 8 flags in 6 stores, reconciled by an effect |
| Settings | `settings/model` (persisted through `shared/persistence`) | settings UI | `settings-store` (fine) |
| Translated titles, "unread", columns | selectors | — | stored |

Stores do not import stores. A reaction across features (e.g. "a new thread opens a tab") goes through
the event bus or an explicit coordinator in `app/`.

# 6. Dependency rules (fitness functions)

[Decision](../../decisions/refactor-enforcement.md). Start as warnings with today's violations as the
baseline; each becomes an error when its baseline reaches zero.

| # | Rule | Where |
|---|---|---|
| R1 | No import cycles (value imports) | all packages |
| R2 | `packages/protocol` imports nothing from the repo | protocol |
| R3 | Agent SDKs (`@anthropic-ai/claude-agent-sdk`, Codex app-server client) are imported only in `adapters/<agent>/` | daemon |
| R4 | `contexts/*` don't import `app/`, `transport/` or another context's internals (only its `index.ts`) | daemon |
| R5 | `daemon/` (desktop) imports no store and no feature | desktop |
| R6 | Components don't import `harnessRequest`; only `features/*/api/` does | desktop |
| R7 | A feature imports another feature only through its `index.ts`; `shared/` imports no feature | desktop |
| R8 | Stores don't import stores | desktop |
| R9 | `localStorage` is touched only in `shared/persistence` | desktop |
| R10 | File size budget: new files ≤ 400 lines (UI) / 600 (daemon); existing larger files may not grow | all |

# 7. Order of work (sketch; the Mikado graphs come in phase 4)

[Decision](../../decisions/refactor-order.md). By pain × reach:

1. Phase 0 baseline (characterization tests for the thread/turn flow and the protocol stream).
2. Rules R1–R10 in CI as warnings (phase 3), plus one reference feature (`features/threads/`) and one
   reference daemon context with an adapter (`contexts/threads` + `adapters/claude`).
3. Desktop state first (P1, P2, P3, P9): split `session-store` into owned stores, transcripts out of
   the list, one writer per fact.
4. Desktop daemon API and event bus (P4).
5. Daemon composition root and handler deps (P5, P6), then `AgentPort` / `TextModel` (P7).
6. Protocol modules per context and expand/contract (P8); vocabulary renames (P11) by codemod last,
   when the boundaries are in place.

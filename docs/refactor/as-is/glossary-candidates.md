---
type: Research
title: "Glossary candidates from the daemon and protocol (as-is)"
description: "Terms used in packages/daemon and packages/protocol (session, chat, thread, workspace, worktree, project, host, agent, bot, workflow, run, turn, step, manager, helper and others), where each appears, and where one word means two things or two words mean one thing; input for the ubiquitous language the person decides in phase 2."
status: draft
tags: [architecture, refactoring, glossary, ddd, daemon, protocol, as-is]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
sources:
  - { id: protocol, resource: "https://github.com/tsubasa-km/zomfy/tree/development/packages/protocol/src", title: "Protocol types and method names" }
  - { id: daemon, resource: "https://github.com/tsubasa-km/zomfy/tree/development/packages/daemon/src", title: "Daemon modules" }
---

# Glossary candidates (as-is)

Candidates only: the person decides the ubiquitous language in phase 2. "Files" counts non-test
files in `packages/daemon/src` (187) and `packages/protocol/src` (41) whose code contains the term
as a word or a camel-case part (`grep -E`, commit `0424327`); it shows reach, not meaning.

## Terms

| Term | Files (daemon / protocol) | Meaning in code | Where (main) | Problem |
|---|---|---|---|---|
| **session** | 75 / 24 | One agent conversation the daemon runs: `SessionInfo`, `SessionRecord`, `_harness/sessions/*` (20 methods) | `session-registry.ts`, `protocol/src/sessions.ts` | Same thing as *chat* and *thread*; also ACP's own session (`session/new`, `session/prompt`) and the agent's own session (`agentState`, Claude session id) — three layers share the word |
| **chat** | 81 / 25 | The same conversation, seen from the UI and agents: `ChatAgentId`, `ChatPermissionMode`, `chat-attachments`, `side-chats`, `chatStatus/*` | `chat-agent-*.ts`, `protocol/src/chat-*.ts` | Synonym of *session*; MCP tools say `list_sessions`/`create_session` while their descriptions and the UI say "chat" |
| **thread** | 36 / 8 | The same conversation again: `thread-title.ts`, `thread-mentions.ts`, `ThreadTitleSummarizer`, `parentId` "child threads" | `thread-title.ts`, `child-reports.ts`, `turn-taking.ts` | Third word for one thing |
| **conversation** | 37 / 5 | The agent CLI's own stored history (Claude JSONL, Codex rollout): `PastConversation`, `agent-conversations.ts`, `cli-conversations.ts`, `claude-conversation-move.ts` | adapters' `*-history.ts` | Distinct meaning, but close to *session*; worth keeping and defining |
| **workspace** | 75 / 26 | A folder Zomfy works in: a project's primary checkout (`isPrimary`), a git worktree it made, a floating workspace (`projectId: null`), a scratch folder (`scratch`) — `Workspace` in `protocol/src/workspaces.ts` | `workspace-manager.ts` and 13 `workspace-*.ts` | The person says *workspace* (ワークスペース) for a **split pane** in the window; in code it is a folder. One word, two things across the boundary person ↔ code |
| **worktree** | 38 / 10 | A git worktree; a kind of workspace | `worktree-*.ts`, `split-*.ts` | Overlaps *workspace* (every worktree is a workspace, not every workspace a worktree); harness tools use both (`claim_worktree` takes a workspace id) |
| **project** | 64 / 17 | A repository or folder the person added: `Project`, `ProjectRepo`, `ProjectGroup`, `CatalogProject` (across hosts) | `workspace-manager.ts`, `project-catalog.ts` | Two shapes: a host's `Project` and the cross-host `CatalogProject`; multi-repo projects (`ProjectRepo`) make *project* ≠ *repo* |
| **repo** | 59 / 22 | A git repository; `GitRepository`, `ProjectRepo`, `WorkspaceRepo` | `repo-layout.ts`, `git-repositories.ts` | Fine; needs one definition against *project* |
| **folder** | 57 / 17 | A plain directory, and the non-git kind of project/workspace (`ProjectKind`) | `folder-paths.ts`, `workspaces.ts` | Used both as "any path" and as a project kind |
| **host** | 100 / 28 | A machine with its own daemon: `HostInfo.id` = `local`, `wsl:<distro>`, `ssh:<target>`; `HostSettings` | `host-settings.ts`, desktop `hostId` everywhere | Collides with *hosting* (GitHub/GitLab: `HostingProviderId`, `hosting-*.ts`, 17 daemon files) and with the relay's "host" link (`/v1/host`, `relayHostId`) |
| **daemon** | 78 / 29 | The Bun process per host | `main.ts` | Mostly in comments; the code calls the same process "harness" (`harness-agent.ts`, `harness-home.ts`, `_harness/*`, `HarnessState`) — two names for one container |
| **agent** | 102 / 28 | (1) a coding agent product (`ChatAgentId`: claude, codex, opencode, …); (2) a running agent in a chat; (3) ACP's "agent" side of a connection — the daemon is the ACP *agent* to the desktop (`createHarnessAgent`) | `chat-agent-*.ts`, `acp-agent-*.ts`, `harness-agent.ts` | One word for product, process and protocol role; `harness-agent.ts` is the daemon's ACP server, not an agent |
| **bot** | 42 / 13 | A named agent in a folder that answers chat platforms and schedules: `Bot`, `bot-*.ts` | `bot-service.ts` | Clear; overlaps *automation* (bots run schedules through `AutomationService`) |
| **automation** | 11 / 5 | A scheduled or triggered prompt: `AutomationRun`, `automation-service.ts` | `automation-*.ts` | Overlaps *workflow* (both run agents on a schedule) and *bot* triggers |
| **workflow** | 25 / 14 | A graph of steps run by agents: `Workflow`, `WorkflowNode`, `WorkflowRun` | `workflow-engine.ts` | Clear; its *step*, *run* and *session step* vocabulary collides (below) |
| **run** | 92 / 30 | `WorkflowRun`, `AutomationRun`, `CleanupRun`, bot runs (`bot-runs.ts`), `runTurn`, `runStepTurn` | many | Four record types and a verb share the word |
| **turn** | 72 / 19 | One prompt and the agent's reply until it stops: `turnStartedAt`, `TurnEndMeta`, `turn-recovery.ts`, `turn-auto-resume.ts` | `claude-turn.ts` (the Claude adapter's whole run), `harness-agent.ts` | `claude-turn.ts` names the Claude adapter after one turn; `TurnPhase` in `turn-taking.ts` is the *person's* turn (your-turn, needs-answer), not the agent's |
| **step** | 26 / 11 | (1) a workflow node run (`WorkflowRunStep`); (2) the options a turn runs with (`StepOptions` in `claude-turn.ts`, `runStepTurn`, `step-path-guard.ts`); (3) a Next steps item (`WrapUpStep`) | `workflow-engine.ts`, `claude-turn.ts`, `wrap-up.ts` | Three meanings |
| **manager** | 37 / 5 | (1) the manager agent role, `SessionRole = 'manager'` (works across every project), with `manager-mcp-server.ts`, `manager-routing.ts`, `_harness/manager/call`; (2) a service class suffix: `workspace-manager.ts`, `terminal-manager.ts`, `lsp-manager.ts` | `protocol/src/manager.ts` (640 lines, 24 commits) | One word for a product role and a code pattern; `protocol/src/manager.ts` also holds the definitions of every harness MCP tool, not only manager things |
| **lead** | 11 / 7 | `SessionRole = 'lead'` "kept only for chats older daemons made; it now means nothing"; and `runBy: 'session' | 'lead'` in workflow nodes | `manager.ts:33`, `workflows.ts:97` | A dead value in one type and a live one in another |
| **helper** | 14 / 6 | (1) a `split_work` helper: an agent in its own worktree whose part is merged back (`split-coordinator.ts`); (2) a workflow step's helper agents that work in the same folder and do not commit (`manager.ts:331`) | `split-*.ts`, `manager.ts` | Two different mechanisms, one word |
| **split** | 73 / 9 | `split_work` (parallel helpers) — and in the desktop, a split pane | `split-*.ts` | Most hits are `String.split`; the term itself collides with the UI's split panes |
| **floating / scratch / primary** | 6 / 2, 8 / 2, 14 / 3 | Kinds of workspace: no project (floating), a quick chat's throwaway folder (scratch), the project's own checkout (primary) | `workspaces.ts` | Three booleans/nulls (`projectId: null`, `scratch`, `isPrimary`) encode one "kind of workspace" |
| **client / window** | 68 / 16, 70 / 15 | A connection to the daemon (`ConnectionClients`, `AskEveryClient`); a desktop window (`WINDOW_ROLE` main / dashboard); the phone is also a client | `connection-clients.ts`, `ask-every-client.ts` | "window" in daemon text means a client, which may be a phone |
| **device / phone** | 7 / 3, 11 / 5 | A paired phone: `device-store.ts`, `remote-devices.ts`, `phone-relay.ts` | — | Two words for one thing |
| **ask / approval / permission** | 67 / 18, 19 / 5, 26 / 9 | A question to the person: tool approval (`session/request_permission`, `permission-asks.ts`, `agent-permissions.ts`), an agent's question (`ask-user-question.ts`), a workflow's `askPerson`, a bot's access request | `ask-every-client.ts` | Several kinds of "needs you" with separate words and records |
| **notice** | 25 / 5 | A transcript item the daemon adds (`sessionUpdate: 'notice'`) and a bot notice (`BotNotice`) | `agent-handoff.ts`, `bot-service.ts` | Two kinds |

## One word, two meanings (boundary markers)

| Word | Meaning A | Meaning B |
|---|---|---|
| workspace | folder or worktree (code) | split pane (the person) |
| agent | coding agent product / running agent | ACP server role (`harness-agent.ts`) |
| host | machine with a daemon | GitHub/GitLab (*hosting*); relay host link |
| manager | the manager agent role | service class suffix (`*-manager.ts`) |
| helper | `split_work` helper in its own worktree | workflow step helper in the same folder |
| step | workflow run step | turn options (`StepOptions`); Next steps item |
| run | workflow / automation / cleanup / bot run | verb (`runTurn`) |
| turn | the agent's turn | the person's turn (`TurnPhase`) |
| lead | dead `SessionRole` value | workflow `runBy` value |

## Two words, one meaning (synonyms to choose between)

| Words | Thing |
|---|---|
| session, chat, thread | one agent conversation run by the daemon |
| daemon, harness | the per-host Bun process |
| device, phone | a paired phone |
| `SessionStatus`, `ManagedSessionStatus` | a chat's status (the second adds `unverifiable`) |

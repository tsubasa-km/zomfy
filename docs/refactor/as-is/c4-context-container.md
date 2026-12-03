---
type: Research
title: "C4 context and container diagrams of Zomfy (as-is)"
description: "Mermaid C4 Context and Container diagrams of the whole system as it is on 2026-12-03: the person, the desktop app, one daemon per host (local, WSL, SSH), the relay Worker and Durable Objects, the phone app, agent CLIs and SDKs, GitHub/GitLab, MCP servers and the bots' chat platforms."
status: draft
tags: [architecture, refactoring, c4, as-is]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T12:00:00Z" }
sources:
  - { id: wrangler, resource: "https://github.com/tsubasa-km/zomfy/blob/development/apps/relay/wrangler.jsonc", title: "Relay Worker config (Durable Objects HUB and DISCORD_GATEWAY)" }
  - { id: daemon-connection, resource: "https://github.com/tsubasa-km/zomfy/blob/development/apps/desktop/src/daemon-connection.ts", title: "How the desktop reaches each host's daemon" }
  - { id: chat-agents, resource: "https://github.com/tsubasa-km/zomfy/blob/development/packages/protocol/src/chat-agents.ts", title: "Agents a chat can run" }
---

# C4: context and containers (as-is)

Diagrams of what exists on commit `0424327`, not of what should exist. Each element carries the
file where it lives. Component level for the daemon is in
[daemon-components.md](daemon-components.md); the desktop's component level is mapped separately.

## Level 1: system context

```mermaid
C4Context
  title Zomfy - system context (as-is, 2026-12-03)
  Person(person, "Person", "Runs and watches coding agents across projects and hosts")
  Person_Ext(asker, "Teammate on a chat platform", "Asks a bot from Discord, Slack, GitHub, Linear")

  System(zomfy, "Zomfy", "Desktop app, one daemon per host, phone app, self-deployed relay")

  System_Ext(agents, "Coding agents", "Claude Agent SDK; Codex app-server; ACP agents: opencode, gemini, grok, copilot, qwen-code, goose, kimi, antigravity")
  System_Ext(anthropic, "Model providers", "Reached by the agents, not by Zomfy")
  System_Ext(hosting, "GitHub / GitLab", "Through the gh and glab CLIs")
  System_Ext(mcp, "MCP servers", "The person's own servers, passed to agents")
  System_Ext(chats, "Chat platforms", "Discord, Slack, GitHub, Linear, webhooks")
  System_Ext(cf, "Cloudflare", "Hosts the person's relay Worker")

  Rel(person, zomfy, "Uses", "desktop window, phone")
  Rel(asker, chats, "Mentions a bot")
  Rel(chats, zomfy, "Events, replies", "HTTPS webhooks, Discord gateway")
  Rel(zomfy, agents, "Spawns and drives", "SDK in-process, stdio JSON-RPC")
  Rel(agents, anthropic, "Model calls")
  Rel(zomfy, hosting, "Reviews, checks, PRs, clone", "gh / glab")
  Rel(agents, mcp, "Tool calls")
  Rel(zomfy, cf, "Runs on", "relay Worker")
```

## Level 2: containers

```mermaid
C4Container
  title Zomfy - containers (as-is, 2026-12-03)
  Person(person, "Person")

  System_Boundary(pc, "Person's computer") {
    Container(desktop, "Desktop app", "Tauri (Rust) + React, apps/desktop", "627 TS modules; windows, panes, stores; starts daemons via src-tauri commands ensure_local_daemon, start_wsl_daemon, start_ssh_daemon")
    Container(daemonLocal, "Daemon (local host)", "Bun, packages/daemon", "187 modules; sessions, agents, worktrees, terminals, workflows, bots; WebSocket ACP server")
    Container(daemonWsl, "Daemon (WSL distro)", "Bun, same package", "One per distro, host id wsl:{distro}")
    ContainerDb(home, "Harness home", "JSON files and SQLite under the host's home", "harness-home.ts; sessions, workspaces, bots, workflow runs, devices")
  }
  System_Boundary(remote, "Remote machine") {
    Container(daemonSsh, "Daemon (SSH host)", "Bun, same package", "Host id ssh:{target}; started over SSH")
  }
  Container(protocol, "Protocol", "TypeScript library, packages/protocol", "221 methods, 20 notifications, types; imported by daemon, desktop, mobile")
  Container(contract, "Relay contract", "TypeScript library, packages/relay-contract", "Versioned daemon↔relay frames; vendored into apps/relay/src/contract")

  System_Boundary(cloud, "Person's Cloudflare account") {
    Container(worker, "Relay Worker", "Cloudflare Worker, apps/relay/src/index.ts", "Webhook and device endpoints")
    ContainerDb(hub, "Hub", "Durable Object, apps/relay/src/hub.ts", "Host links, deliveries queue, phone device keys")
    Container(dgw, "DiscordGateway", "Durable Object, apps/relay/src/discord-gateway.ts", "Holds the Discord gateway socket")
  }
  Container(phone, "Phone app", "Expo / React Native, apps/mobile", "34 modules; chats and approvals per host")

  System_Ext(claudeSdk, "Claude Agent SDK", "@anthropic-ai/claude-agent-sdk, in the daemon process")
  System_Ext(codex, "Codex app-server", "codex app-server, JSON-RPC over stdio")
  System_Ext(acpAgents, "ACP agents", "opencode, gemini, grok, copilot, qwen-code, goose, kimi, antigravity over ACP stdio")
  System_Ext(managerMcp, "Zomfy harness MCP server", "manager-mcp-server.ts, served by the daemon to its own agents")
  System_Ext(userMcp, "Person's MCP servers")
  System_Ext(gh, "GitHub / GitLab", "gh, glab CLIs")
  System_Ext(chats, "Discord, Slack, GitHub, Linear, webhooks")

  Rel(person, desktop, "Uses")
  Rel(person, phone, "Uses")
  Rel(desktop, daemonLocal, "ACP JSON-RPC + _harness/* extensions", "WebSocket, token in subprotocol")
  Rel(desktop, daemonWsl, "Same protocol", "WebSocket")
  Rel(desktop, daemonSsh, "Same protocol", "WebSocket through SSH")
  Rel(daemonLocal, home, "Reads, writes")
  Rel(daemonLocal, claudeSdk, "query()")
  Rel(daemonLocal, codex, "Spawns")
  Rel(daemonLocal, acpAgents, "Spawns")
  Rel(claudeSdk, managerMcp, "Tool calls")
  Rel(claudeSdk, userMcp, "Tool calls")
  Rel(daemonLocal, gh, "Runs")
  Rel(daemonLocal, worker, "One outbound link /v1/host", "WebSocket, relay-link.ts")
  Rel(worker, hub, "Routes")
  Rel(worker, dgw, "Routes")
  Rel(chats, worker, "Events", "HTTPS")
  Rel(phone, worker, "/v1/device/{host}/ws, end-to-end sealed ACP", "WebSocket")
  Rel(phone, daemonLocal, "Direct route on the LAN, /v1/pair and gateway socket", "WebSocket, remote-gateway.ts")
```

## Notes on the diagram, with numbers

| Relationship | Where | Measured fact |
|---|---|---|
| Desktop ↔ daemon | `apps/desktop/src/daemon-connection.ts` (830 lines), `packages/daemon/src/websocket-server.ts` | One connection per host; 20 `onNotification` handlers (19 `_harness/*` notifications and ACP `session/update`) and 2 `onRequest` handlers (`session/request_permission`, `_harness/manager/call`) in the desktop |
| Who starts a daemon | `daemonInfo()` in `daemon-connection.ts` | `ensure_local_daemon`, `start_wsl_daemon`, `start_ssh_daemon` Tauri commands (Rust, not mapped here) |
| Contract | `packages/protocol/src/index.ts` | 221 methods and 20 notifications in 33 files; ACP's own `initialize`, `authenticate`, `session/new`, `session/load`, `session/prompt`, `session/cancel`, `session/update`, `session/request_permission` carry the chat itself |
| Daemon → agents | `claude-turn.ts`, `codex-app-server.ts`, `acp-agent-session.ts` | 12 daemon files import `@anthropic-ai/claude-agent-sdk` directly, in 7 of 17 components (see daemon-components.md) |
| Daemon → relay | `relay-link.ts`, `connector-client.ts` (bots), `phone-relay.ts` (phone) | 16 daemon files import `@zomfy/relay-contract` |
| Relay contract copy | `scripts/relay-vendor.ts` | `packages/relay-contract/src` (18 files) is copied into `apps/relay/src/contract` so the Worker deploys without workspace dependencies; a test fails when they differ |
| Phone → host | `apps/mobile/src/lib/host-connection.ts` (404 lines), `relay-client.ts` (403 lines) | The phone imports `@zomfy/protocol` in 21 files and uses 8 of the 241 protocol entries |
| Daemon → agents' tools | `manager-mcp-server.ts`, `harness-agent.ts` | 12 local tools are registered in `harness-agent.ts` (`localTools.set`), e.g. `terminal_*`, `wrap_up` |

One relationship is two-way on the same link: `_harness/manager/call` is a request the **daemon**
sends to a desktop window, so a manager agent on one host can reach sessions on any host the window
is connected to (`apps/desktop/src/manager/manager-tool-runner.ts`, 643 lines). The desktop is
therefore also a router between daemons, not only a client.

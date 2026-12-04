---
type: Spec
title: Fork a Codex thread
description: Branch a Codex conversation at its latest exchange or a selected earlier exchange over ACP or Direct.
status: stable
x-zomfy-implementation: done
tags: [chat, codex, daemon, desktop]
generated: { by: "codex/gpt-6", at: "2026-12-04T05:33:21Z" }
sources:
  - id: app-server
    resource: https://learn.chatgpt.com/docs/app-server
    title: Codex App Server protocol
  - id: local-schema
    resource: "`codex app-server generate-ts --experimental` from codex-cli 0.171.0"
    title: Installed Codex CLI thread fork schema
  - id: codex-acp
    resource: https://github.com/agentclientprotocol/codex-acp/pull/435
    title: Codex ACP session forks
  - id: acp-fork
    resource: https://agentclientprotocol.com/rfds/session-fork
    title: Forking of existing ACP sessions
---

# Problem

People can branch a Claude conversation to explore a different approach. Zomfy currently disables the
same actions for Codex, which makes people repeat the context in a new chat.

# Behavior

- **Fork Thread** opens a new Codex thread in the same workspace and working folder, with the same
  thread options and the source conversation through its latest exchange.
- **Fork from here** opens a new Codex thread through the selected prompt and its response. Later
  exchanges are excluded from both the displayed history and Codex's context. A new prompt in either
  thread continues its own conversation. The fork shares the existing working files.
- The host uses its selected [Codex connection](codex-app-server.md). Direct uses `thread/fork` and
  can end the copy at a specified turn. ACP uses `session/fork` when advertised by the adapter and
  uses codex-acp's message fork points, available since 1.8.0, for an earlier exchange.
  Zomfy verifies the resulting cutoff over Direct because an older App Server can ignore an
  unknown request field.[^app-server][^local-schema][^codex-acp][^acp-fork]
- A thread that still needs to hand its imported conversation to Codex copies the selected history
  and hands it over on the fork's first message.
- The source must be idle for a Codex fork. If the installed connection cannot fork or the selected
  exchange cannot be mapped to a safe cutoff, Zomfy explains the issue and leaves the source open.
  The new thread is listed only after a successful fork. An earlier-exchange request must never
  silently copy later exchanges.
- Conversation branching is the scope of this feature. Rewind and git worktree management are
  separate actions.

# Acceptance

- On Direct and ACP with fork-point support, send three exchanges and fork from the second. The new
  Codex thread shows and continues with only the first two exchanges. The source keeps all three.
- Fork the whole thread, restart the daemon, and continue the fork. The two threads retain distinct
  conversation IDs and can continue independently.
- Exercise an existing thread created before the feature, a moved or imported conversation, and a
  thread that has switched agents. Verify that the selected exchange is honored wherever the
  connection can resolve it and that an ambiguous or unsupported cutoff returns a clear error.
- Check the existing tab action and prompt-row action in a desktop preview. Verify the idle, busy,
  and unsupported cases and the existing Claude fork behavior.

# Open questions

None at the product level. The generated schema for Codex CLI 0.171.0 includes the Direct turn
cutoff. Earlier releases are checked against the history they return at runtime.[^local-schema]

[^app-server]: Codex App Server protocol.
[^local-schema]: Installed Codex CLI thread fork schema.
[^codex-acp]: Codex ACP session forks.
[^acp-fork]: Forking of existing ACP sessions.

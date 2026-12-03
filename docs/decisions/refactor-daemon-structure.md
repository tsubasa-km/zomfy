---
type: Decision
title: "Refactor: the daemon as contexts with ports and adapters"
description: "Proposed: split harness-agent.ts into a wiring-only composition root, give each context explicit dependencies instead of the HandlerContext bag, and put every agent SDK behind an AgentPort (and a TextModel port for one-shot text)."
status: draft
tags: [refactoring, daemon, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

From the [daemon components map](../refactor/as-is/daemon-components.md): `harness-agent.ts` has 1,249
lines, 80 imports and 97 commits (the most changed file); it wires every service, holds 12 tools and a
330-line `prompt()`. `HandlerContext` is a 22-field service bag with a mutable `services` slot handlers
fill for each other, which forces a registration order (`bot-handlers.ts:136`). The Claude Agent SDK is
imported by 12 files in 7 components; 12 components form one import cycle; titles, workflow suggestions
and commit messages call the Claude adapter directly.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Contexts + ports and adapters** (recommended): `app/compose.ts` wires only; `contexts/<x>/` each with its handlers taking explicit deps; `AgentPort` for Claude/Codex/ACP, `TextModel` for one-shot text; SDKs only in `adapters/` | The most moves (~187 files into folders); ports to design; done in many small steps | Cycles broken at the root; a new agent is one adapter; tests use fake ports; agents get a clear place for each change |
| B | Split `harness-agent.ts` and `HandlerContext` only, keep the flat file layout | Fewer moves | The composition root gets readable, but the 12-component cycle and SDK sprawl stay |
| C | Leave the daemon, refactor the desktop only | No daemon work | The most-changed file keeps growing; agent changes keep landing in it |

# Decision

Open. Recommended: A, started with B's two steps (they are A's first leaves), then `AgentPort` with the
Claude adapter as the reference.

# Consequences

- Rules R3 (SDKs only in adapters) and R4 (contexts through `index.ts`) in [the design](../refactor/to-be/design.md#6-dependency-rules-fitness-functions).
- Branch by Abstraction for `AgentPort`: interface first, callers moved, adapters behind it.

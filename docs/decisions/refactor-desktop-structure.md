---
type: Decision
title: "Refactor: the desktop as feature folders with a daemon API and an event bus"
description: "Proposed: features/<context>/{ui,model,api} with one public index.ts each, a daemon/ module that only connects and publishes events, and no component calling harnessRequest directly."
status: draft
tags: [refactoring, desktop, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

From the [desktop maps](../refactor/as-is/desktop-components.md): 627 files grouped into 17 areas that
import each other in 56 two-way pairs; a 26-file load-time cycle across chat, tab layout, right sidebar,
terminal and bots; 109 files import `harnessRequest` directly (63 components);
`daemon-connection.ts` (830 lines, 12 responsibilities) imports 8 stores to deliver notifications and
sits in a 13-module cycle ([details](../refactor/as-is/desktop-daemon-connection.md)).

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **`features/<x>/{ui,model,api}` + `shared/` + `daemon/` + `app/`** (recommended) | Moves most files once (by codemod); each feature's public `index.ts` to define | A place for every change; cycles broken by direction rules; components stop knowing the protocol |
| B | Full Feature-Sliced Design (`app/pages/widgets/features/entities/shared`) | More layers and rules to learn; more decisions per file | Stricter layering, tool support (Steiger) |
| C | Keep folders, add only the API layer and the event bus | Fewer moves | Fixes P4 but leaves 56 two-way area pairs and the big cycle |

# Decision

Open. Recommended: A. B's extra layers (widgets/entities) don't pay for an app with one main screen.

# Consequences

- Rules R5–R7 in [the design](../refactor/to-be/design.md#6-dependency-rules-fitness-functions).
- `daemon-connection.ts` shrinks to connection + request + event bus; notification handling moves into
  each feature's `model/`.

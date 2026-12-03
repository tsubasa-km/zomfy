---
type: Decision
title: "Refactor: the protocol as per-context modules changed by expand/contract"
description: "Proposed: each context declares its methods and notifications in its own protocol module, registered without editing index.ts; every change goes expand/contract; unused items are removed."
status: draft
tags: [refactoring, protocol]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

From the [event catalogue](../refactor/as-is/event-catalogue.md) and
[measurements](../refactor/as-is/measurements.md): 221 methods and 20 notifications; adding an area means
editing `protocol/src/index.ts` in four places (149 lines, 41 commits); notifications are full snapshots
to every client; 10 items unused; `plugins/changed` is sent and handled by nobody. Workflow files change
together across three packages 39–77% of the time.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Per-context modules with a typed registry; expand/contract for every change; remove unused items** (recommended) | Reorganise the protocol package; a registry type | Adding a method touches one module; fewer merge conflicts; clear owners |
| B | Also move notifications to deltas | A larger change to daemon and every client | Less traffic and fewer full replaces — worth doing per context later, after the stores are split |
| C | Leave the protocol as it is | — | Conflicts and the 4-place edit stay |

# Decision

Open. Recommended: A now; B context by context when a store's split shows it is needed.

# Consequences

- Consumer contract tests between the daemon and each client.
- Rule R2 (protocol imports nothing).

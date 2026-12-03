---
type: Decision
title: "Refactor: one owner per piece of client state"
description: "Proposed: split session-store into stores owned by features, keep transcripts in their own store keyed by thread, let only daemon events write daemon facts, compute derived values in selectors, and pick one store mechanism."
status: draft
tags: [refactoring, desktop, state]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

From [desktop-state.md](../refactor/as-is/desktop-state.md): `session-store.ts` has 1,161 lines, 244
importers and 69 exports, ~45 for single features (S1). A streamed chunk replaces the whole session list
(S2). A thread's `status` has 7 write sites in 3 files (S3). Eight facts are stored two or three times
(S4); 16 store→store imports (S5); derived values stored (S6); three store mechanisms (S8); 31
`localStorage` keys in 30 files (S9).

# Options — store mechanism

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Keep the in-house `createExternalStore`, make it the only one** (recommended) | Port 24 hand-wired stores and `session-store` onto it; add selectors with equality | No new dependency; already used 49 times; small and known |
| B | Adopt zustand (slices, selectors, persist middleware) | A new dependency; migrate all stores | Well-known patterns and docs agents already know; persistence middleware |
| C | Keep all three | — | Nothing |

# Options — transcripts

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Own store keyed by thread id, appended per chunk; components subscribe to one thread** (recommended) | Change 13 subscribers; the thread list no longer carries items | A chunk re-renders only that transcript; the 16 ms batching can go |
| B | Keep in the list, add finer selectors | Less change | The list still changes per chunk |

# Decision

Open. Recommended: mechanism A (or B if the person prefers a known library), transcripts A, and the
ownership table in [the design](../refactor/to-be/design.md#5-who-owns-each-piece-of-state).

# Consequences

- Rules R8 (stores don't import stores) and R9 (persistence in one module).
- Optimistic UI (sending, resuming) goes through one `pendingSend` field per thread instead of writing
  `status`.

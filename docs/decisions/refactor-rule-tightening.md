---
type: Decision
title: "Refactor: stricter architecture rules"
description: "the person's choice of the strict rules: baselines only go down, cross-store reads only in selector modules, no export * in index files, no SDK types outside adapters, a typed event bus, hidden cycles only with an ADR, R10 exceptions only through a decision; plus D1-D3 of the threads-store plan."
status: stable
tags: [refactoring, ci, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

After the first rules ([enforcement](refactor-enforcement.md)), the person chose the strict version of
each rule ("堅め"): when a rule turns out impractical, the agent stops and reports it instead of
loosening it. This file records what the person decided, as passed on to the agent; it adds nothing.

# Decision

Accepted 2026-12-03 by the person:

1. Baselines only go down: CI fails if any rule's baseline count (or the size-budget baseline) increases
   versus `development`'s; `arch:baseline` may only remove entries. Raising one needs the person's
   approval.
2. R8: a store may not write another store's state; reading another store is allowed only in designated
   selector modules (e.g. `features/*/model/selectors.ts` or `app/` coordinators). Store =
   `features/*/model/*-store.ts` plus today's `stores/*-store.ts` and `session-store.ts`.
3. No `export *` in any `index.ts` (`features/`, `contexts/`, `shared/`); `adapters/*` may not re-export
   SDK types, and nothing outside `adapters/` imports SDK types, type-only included.
4. The event bus (when it exists) is typed: the rule is specified now in
   [rules](../refactor/rules.md), and a type-level test guards it when plan step L15 builds the bus.
5. Hiding cycles: dynamic `import()` and run-time registries used to break an import cycle are forbidden
   unless the file carries `// arch-exception: docs/decisions/<file>.md`, a reference to an accepted ADR
   that the check verifies. Dynamic imports in app code are detected with a baseline.
6. R10 stays strict (it fails, as before). Exceptions only through an exceptions list where each entry
   names an accepted decision.

From the [threads-store plan](../refactor/plan/threads-store.md):

- D1: optimistic writes (title, archive, options, `seenAt`) go into a per-thread overlay, separate from
  the daemon's facts, cleared when the daemon's fact arrives.
- D2: `ts-morph` is added as a root dev dependency (its own commit) for the codemods.
- D3: fix R8's store pattern (plan step L1).

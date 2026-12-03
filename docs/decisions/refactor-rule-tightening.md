---
type: Decision
title: "Refactor: stricter architecture rules"
description: "baselines only go down, R8 limits cross-store reads to selector modules, no export * in index files, no SDK types leaving adapters, dynamic imports and injected callbacks need an accepted decision, and R10 exceptions need one too."
status: stable
tags: [refactoring, ci, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

The first rules ([enforcement](refactor-enforcement.md), [rules](../refactor/rules.md)) catch new
violations, but they leave ways to make the check green without meeting its intent: regenerating a
baseline, hiding a dependency behind `export *`, a dynamic `import()` or a callback installed at run time,
and a store pattern that also caught plain model files. AGENTS.md ("The architecture rules") lists these
dodges. The person asked for the rules to be strict ("堅め"): when a rule turns out impractical, the agent
stops and reports instead of loosening it.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Close each dodge with a check; exceptions only through an accepted decision** (chosen) | More checks to keep; some legitimate patterns need a decision first | Green means the intent is met; every exception is visible and has a reason |
| B | Keep the rules as they are and rely on review | Nothing now | Dodges stay possible and are copied |

# Decision

Accepted 2026-12-03: A, as the person specified:

1. Baselines only go down. CI fails when a rule's baseline (or the size-budget baseline) gains an entry
   or a rule loses severity compared with the branch's merge base on `development`; `arch:baseline` only
   removes entries. Raising one needs the person's approval, recorded as an entry in
   `scripts/arch/baseline/approvals.json` that names an accepted decision.
2. R8: a store does not import another store (type-only included). Reading several stores happens only
   in designated selector modules (`features/*/model/selectors.ts`, which only read) or in `app/`
   coordinators. A store is `features/*/model/*-store.ts`, `stores/*-store.ts` or `session-store.ts`.
3. No `export *` in any `index.ts` under `features/`, `contexts/` or `shared/`. Adapters do not re-export
   the agents' SDK types; nothing outside the adapters imports them, type-only included (R3).
4. The desktop event bus is typed. Its rule is specified in [rules](../refactor/rules.md) now, and a
   type-level test guards it when the bus is built (plan step L15).
5. A dynamic `import()` or a callback installed at run time into a module-level slot is allowed only in a
   file that carries `// arch-exception: docs/decisions/<file>.md` naming an accepted decision. Today's
   occurrences are a baseline.
6. R10 stays strict. A file may exceed its budget only through an entry in
   `scripts/arch/baseline/size-exceptions.json` that names an accepted decision.

Also accepted the same day: D1 (optimistic writes of title, archived, options and `seenAt` go to a
per-thread overlay, cleared by the daemon's fact), D2 (`ts-morph` as a root dev dependency for codemods)
and D3 (fix R8's store pattern), from the [threads-store plan](../refactor/plan/threads-store.md).

# Consequences

- A new rule starts with today's violations only when `approvals.json` names this decision (or a later
  one) for it.
- Weakening a rule's pattern lowers its count without tripping the ratchet; rule definitions change only
  with the person's agreement and are reviewed as such.
- Plan steps that injected a resolver (L13) move functions instead.

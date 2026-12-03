---
type: Decision
title: "Refactor: first baselines of the hidden-dependency rules, translation tables outside R10, and R7 for code outside features"
description: "The person approved today's 23 dynamic imports and 9 run-time callbacks as the first baselines of R1's new rules, had the 2 SDK type leaks fixed instead of baselined, and exempted translation tables from R10 until they are split per feature, and widened R7 to code outside features."
status: stable
tags: [refactoring, ci, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

The [stricter rules](refactor-rule-tightening.md) add `R1-no-dynamic-import`, `R1-no-injected-callbacks`
and `R3-adapters-keep-sdk-types-inside`. A new rule starts with violations in its baseline only with
the person's approval ([rules](../refactor/rules.md), "Baselines only go down"). R10 also left
`apps/desktop/src/i18n/` out of the size budget without a decision.

# Decision

Accepted 2026-12-03 by the person. This is the person's approval, recorded by the agent; the agent did
not approve anything itself.

1. `R3-adapters-keep-sdk-types-inside` starts at 0: its two violations (`ControlLaunch` in
   `claude-control.ts`, `StepOptions` in `claude-turn.ts`) are fixed first, with the daemon's own types
   and the SDK's types kept inside the adapter.
2. Approved as first baselines, to be reduced by plan steps L13, L14 and later work:
   - `R1-no-dynamic-import`: the 23 dynamic imports in the desktop app at this decision;
   - `R1-no-injected-callbacks`: the 9 run-time callback slots at this decision.
   A new dynamic `import()` needs an `// arch-exception:` comment naming an accepted ADR.
3. Translation tables (`apps/desktop/src/i18n/`) are exempt from R10 until they are split per feature
   under `features/`; from then on they come back under R10.
4. R7 is widened: anything outside a feature (`session-store`, `stores/`, `lib/`, `components/`, …)
   imports a feature only through its `index.ts`.
5. R4 is widened the same way (the person, later on 2026-12-03): anything in the daemon outside
   `contexts/` (`app/`, `transport/`, handlers, `adapters/`, today's flat modules) imports a context
   only through its `index.ts` (`R4-outside-contexts-through-index`, baseline 0).

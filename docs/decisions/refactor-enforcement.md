---
type: Decision
title: "Refactor: how the dependency rules are enforced"
description: "Proposed: enforce rules R1–R10 in CI, starting as warnings with a baseline of today's violations, using either dependency-cruiser or the repo's own scripts/arch checker."
status: draft
tags: [refactoring, ci, architecture]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

Agents copy the patterns they see; without mechanical checks the new structure decays again
([research](../research/refactoring-approach.md)). Phase 1 added `scripts/arch/import-graph.ts`, which
already computes the import graph and cycles with no new dependency.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **dependency-cruiser** (dev dependency) with `forbidden` rules and a baseline (recommended) | One dev dependency (its own commit); a config file | Mature rule language, baselines, readable reports, the rule's comment shown on failure |
| B | Extend `scripts/arch/` into a rule checker run in CI | Writing and maintaining our own checker | No dependency; exactly our rules |
| C | eslint-plugin-boundaries | Adds ESLint (the repo has no ESLint today) | Errors in the editor |

# Decision

Open. Recommended: A. Fall back to B if a new dependency is unwanted.

# Consequences

- CI runs the check after typecheck; failures print the rule's fix and the ADR it comes from.
- The size budget (R10) is a small script either way.

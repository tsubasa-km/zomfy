---
name: structured-refactor
description: >-
  Plan and run a refactor or re-architecture the way human engineers do: map the as-is with C4
  diagrams, dependency graphs, hotspots and a glossary; have the person decide the to-be in ADRs;
  encode the boundaries as CI rules before moving code; then execute as a Mikado graph of small,
  named, test-gated steps (Strangler Fig, Branch by Abstraction, expand/contract, codemods). Use it
  whenever a change restructures more than one module — a refactor, cleanup, "reorganize", "split
  this file/store", module boundaries, layering, architecture review, tech-debt plan, or a
  multi-file move or rename — even if nobody says "architecture". リファクタ、構造の整理、作り直し、
  モジュール分割、依存関係の整理、設計の見直しを頼まれたら、スキル名を言われなくても使う。
---

# Structured refactor

## 1. Why this skill exists

Coding agents (you included) are weak at exactly what a refactor needs most:

- **Losing the thread across files.** Agents solve ~22% of multi-file refactorings against ~87% for
  humans; the main failure is losing track of what was done (RefactorBench, ICLR 2025).
- **Structure decays under agent edits.** Agent code grows more bloated and coupled, and detailed
  prompts don't stop it; what helps is explicit, up-front architecture.
- **Copying what is there.** Agents imitate existing patterns, bad ones too.
- **Unsafe hand edits.** Hand-edited refactorings break behaviour; scripted, tested transformations
  don't.

So do not improvise a refactor. Split it: **the person owns decisions and invariants** (boundaries,
names, ownership, contracts); **you own evidence, drafts, mechanical transformation and
verification**; **deterministic tools** (graphs, tests, lint rules, codemods) referee both.

## 2. The phases

Run them in order. Each produces files in the repo (in this repo: `docs/`, OKF format), so state
lives on disk, not in your context. Never skip to phase 5.

| Phase | You produce | Who decides |
|---|---|---|
| 0. Baseline | Characterization tests that pin current behaviour; prove they fail on a deliberately injected break | Person picks scenarios |
| 1. Map the as-is | Dependency graph and cycles; hotspot ranking (churn x size/complexity); change coupling; as-is C4 diagrams; event catalogue; glossary | Person names what hurts |
| 2. Design the to-be | Context map; to-be C4 diagrams; dependency rules; state-ownership table; contract-change policy; **options with trade-offs per decision** | **Person decides**, one ADR per decision |
| 3. Encode rules first | Boundary rules in CI as warnings with a baseline (known violations allowed, new ones fail); lint messages that state the fix; one reference implementation per kind of module | Person reviews |
| 4. Plan | A Mikado graph per goal, persisted as a file, ordered by hotspot value | Person orders and prunes |
| 5. Execute | One leaf = one branch = one bounded change, through codemods where mechanical, gated by tests and rules, reviewed against the checklist | Person merges |
| 6. Lock in | Flip warnings to errors at zero violations; size budgets; periodic conformance PRs; re-measure hotspots | Person owns rule changes |

Details and commands for each technique: `references/mapping.md` (phases 0–1),
`references/target-shapes.md` (phase 2), `references/safe-steps.md` (phases 4–5),
`references/guardrails.md` (phases 3 and 6). Evidence and links: `references/sources.md`.

## 3. Rules while doing it

- **Diagrams and tables, not prose, for structure.** Every map and design is a C4 diagram as code
  (Mermaid or Structurizr DSL), a table, or a graph. Prose explains a diagram; it doesn't replace it.
- **Measure before you claim.** "X is a god module" needs a number: fan-in, imports, lines, churn.
  Generate maps with scripts, not from memory, and say what you could not measure.
- **Draft decisions, don't make them.** For each design question give 2–3 options, what each costs
  and buys, and a recommendation. The person picks; write the ADR (context, decision, consequences,
  status).
- **Name each step.** Every execution step is a named refactoring (Move Function, Extract Module,
  Introduce Parameter Object, Branch by Abstraction step 2…). An unnamed "clean up" is not a step.
- **One leaf per branch.** Keep each change small enough that tests and rules judge it fully. If a
  step breaks things you didn't expect, revert it and add the prerequisite to the Mikado graph
  instead of patching forward.
- **Script mechanical moves.** File moves, renames and import rewrites across many files go through
  a codemod (ts-morph / jscodeshift) or the language server's rename, committed with the script.
  Never hand-edit dozens of files.
- **Contracts change in expand/contract.** Add the new shape, migrate consumers, then remove the
  old, each in its own commit.
- **Behaviour stays the same.** A refactor step changes no behaviour; a behaviour change is a
  separate, spec'd feature.
- **Never game a rule.** Meeting a rule's letter while missing its intent (raising a baseline, hiding a
  dependency behind a callback, registry, dynamic import or re-export, splitting a file at an arbitrary
  line, copying state to dodge an ownership rule) is worse than failing it: it ships the damage and
  hides it. When a rule blocks the right change, stop and report the conflict to the person with a
  proposal; rules and baselines change only with their agreement, and baselines only go down.
- **When a mistake repeats, fix the rule.** Update the ADR, the lint rule or the reference
  implementation, then redo the affected steps.

## 4. Review checklist (each execution step)

- Does it match the to-be diagram and the ADRs? Does it import only what the rules allow?
- Does each piece of state still have exactly one owner; is derived state computed, not copied?
- Does it look like the reference implementation for its kind?
- Did any file grow past its budget, or did a new cycle appear?
- Characterization tests, typecheck and boundary rules pass, and behaviour is unchanged?
- Was every mechanical change made by a script that is in the commit?

## 5. Reporting

Report in the person's language. Lead with the diagram or table that changed and the decision you
need from them, if any. Say what was measured and what was not.

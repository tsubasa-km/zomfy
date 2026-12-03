---
type: Research
title: "Refactor rules in CI: R1–R10 and their baselines"
description: "How the to-be dependency rules R1–R10 are checked (dependency-cruiser, identifier scans, size budget), today's violation count per rule that the refactor drives to zero, how to run the check locally, and how to turn a rule into an error."
status: stable
tags: [architecture, refactoring, ci]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
sources:
  - { id: design, resource: "to-be/design.md", title: "Zomfy's target structure, section 6: dependency rules" }
  - { id: enforcement, resource: "../decisions/refactor-enforcement.md", title: "Decision: how the dependency rules are enforced" }
---

# Refactor rules in CI

These rules carry the accepted design; passing them is not the goal. Never make the check green
without meeting a rule's intent (no baseline raised to let a violation in, no dependency hidden, no
arbitrary split): when a rule blocks the right change, stop and report it to the person. Why, and the
list of dodges, is in [AGENTS.md](../../AGENTS.md) under "The architecture rules".

Phase 3 of the refactor: the rules of the [to-be design](to-be/design.md) (section 6) run in CI before
any code moves ([decision](../decisions/refactor-enforcement.md)). Every rule starts at severity
`warn` with today's violations recorded as a baseline, so only **new** violations fail. Each failure
prints the rule's fix and links the decision.

| Piece | File |
|---|---|
| Module rules R1–R8 (dependency-cruiser) | `.dependency-cruiser.cjs` |
| Runner and baseline compare | `scripts/arch/rules.ts` |
| Source rules (identifiers and syntax: R6 today, R8 selectors, R9) | `scripts/arch/source-rules.ts` |
| Size budget R10 | `scripts/arch/size-budget.ts` |
| Baselines | `scripts/arch/baseline/dependency-rules.json`, `scripts/arch/baseline/size-budget.json` |

# Baseline (commit of this page)

The table the refactor drives to zero. Module rules count violating import edges ("from → to"); the
identifier rules and R10 count files. Rules for folders that do not exist yet (daemon `contexts/`,
`adapters/`; desktop `features/`, `daemon/`) are written for the to-be paths and start applying as code
moves there; where today's code has an equivalent, a rule for it is listed with "today".

| # | Rule (name in the output) | Checks | Baseline |
|---|---|---|---|
| R1 | `R1-no-value-cycles` | import cycles through value imports (type-only and dynamic imports don't count), all packages | **23** (desktop 21, daemon 1, protocol 1) |
| R2 | `R2-protocol-imports-nothing` | `packages/protocol` importing `apps/`, `scripts/` or another package | 0 |
| R3 | `R3-claude-sdk-only-in-adapter` | `@anthropic-ai/claude-agent-sdk` imported outside `daemon/src/adapters/claude/`; today's adapter files allowed: `claude-*.ts` (catalog, control, executable, history, turn, …) and `live-claude-queries.ts` | **7** (`ask-user-question`, `commit-message-generator`, `handlers/chat-status-handlers`, `step-path-guard`, `thread-title`, `usage-limits`, `workflow-suggestions`) |
| R3 | `R3-codex-app-server-only-in-adapter` | the Codex app-server client (`codex-app-server-rpc.ts`, `-events.ts`; to-be `adapters/codex/` internals) used outside `codex-app-server*.ts` / `adapters/codex/` | 0 |
| R4 | `R4-contexts-not-into-app-or-transport` | `daemon/src/contexts/*` importing `app/` or `transport/` | 0 (no `contexts/` yet) |
| R4 | `R4-contexts-through-index` | a context importing another context other than through its `index.ts` | 0 (no `contexts/` yet) |
| R5 | `R5-desktop-daemon-imports-no-store-or-feature` | `desktop/src/daemon/` — today `daemon-connection.ts` — importing a store, `features/` or `components/` | **9** (`session-store` and 8 stores) |
| R6 | `R6-only-feature-api-requests` | importing the to-be `desktop/src/daemon/request.ts` outside `features/*/api/` | 0 (no `daemon/` yet) |
| R6 | `R6-harnessRequest-only-in-feature-api` (today) | files importing `harnessRequest` outside `features/*/api/` and the daemon layer | **109** files |
| R7 | `R7-features-through-index` | a feature importing another feature other than through its `index.ts` | 0 (no `features/` yet) |
| R7 | `R7-shared-imports-no-feature` | `desktop/src/shared/` importing `features/`, `components/` or a store | 0 |
| R8 | `R8-stores-do-not-import-stores` | a store (`session-store.ts`, `stores/*-store.ts`, `features/*/model/*-store.ts`) importing another store, type-only included | **25** |
| R8 | `R8-cross-store-reads-only-in-selectors` | a file in `features/<x>/model/` other than a store or `selectors.ts` importing a store outside `features/<x>/model/` | 0 (no `features/` yet) |
| R8 | `R8-selectors-read-only` | `features/*/model/selectors.ts` importing from a store anything but readers (`get*`, `use*`, `subscribe*`, `select*`, `is*`, `has*`, `find*`, `all*`, `when*`) or types | 0 (no `features/` yet) |
| R9 | `R9-localStorage-only-in-persistence` | files mentioning `localStorage` outside `desktop/src/shared/persistence/` | **30** files |
| R10 | size budget | non-test source over 400 lines in `apps/desktop/src/components`, over 600 elsewhere | **37** files (may not grow) |

The exact entries are in the baseline files. `bun run arch:check` prints the current count next to the
baseline for every rule.

# Run it locally

```bash
bun run arch:check      # both checks, about 9 s; the same step CI runs after typecheck
bun scripts/arch/rules.ts          # R1–R9 only
bun scripts/arch/size-budget.ts    # R10 only
```

A failure lists each new violation with the rule's fix. Fix the code; do not add new violations to the
baseline (doing so needs the person's approval, like any rule change).

# After fixing violations: lower the baseline

When a change removes known violations, the check says so ("N fixed"). Lock the gain in, in the same
change:

```bash
bun run arch:baseline   # rewrites both baseline files from today's code
```

Review the diff of `scripts/arch/baseline/*.json`: it should only remove entries (or shrink line counts).
Update the table above when a count changes.

# Turn a rule into an error

When a rule's baseline reaches 0:

1. In `.dependency-cruiser.cjs` (module rules) or in `SOURCE_RULES` of `scripts/arch/source-rules.ts`
   (source rules), change the rule's `severity` from `'warn'` to `'error'`.
2. Run `bun run arch:check`. A rule at `error` fails on every violation, baseline or not, and
   `--update` refuses to record violations of it.
3. Mark the rule "error" in the table above.

A "today" rule (R3's allow-list, R5 on `daemon-connection.ts`, R6 on `harnessRequest`) is deleted once
the code it guards has moved to the to-be folder and the to-be rule covers it. R10 has no severity: a
file leaves its baseline when it is split under budget and `arch:baseline` is run.

# What is not encoded

- **Source rules read syntax, not types.** R6 (today) catches named, aliased and namespace imports and
  re-exports of `harnessRequest` from `daemon-connection.ts`; R9 catches the identifier or string
  `localStorage`. A known file that adds more uses does not fail; the count is per file.
- **R8 tells a reader from a writer by its name.** A selector module may import `get*`/`use*`/… from a
  store; a writer named like a reader would pass. Name writers as writers.
- **R6's to-be rule assumes the request function lives in `apps/desktop/src/daemon/request.ts`.**
  Rename the path in `.dependency-cruiser.cjs` if the reference implementation picks another file.
- **R10 skips translation tables** (`apps/desktop/src/i18n/`), which grow with every feature by design,
  and tests, fixtures and `.d.ts` files.
- **R1 baselines edges, not cycles.** A known edge stays allowed even if the cycle around it changes; a
  new edge that closes a cycle fails.
- dependency-cruiser parses with TypeScript 6 (root dev dependency): it does not support TypeScript 7,
  which the packages use for typechecking.

---
type: Research
title: "Refactor rules in CI: R1–R10 and their baselines"
description: "How the to-be dependency rules R1–R10 are checked (dependency-cruiser, identifier scans, size budget), today's violation count per rule that the refactor drives to zero, how to run the check locally, and how to turn a rule into an error."
status: stable
tags: [architecture, refactoring, ci]
generated: { by: "claude-code/opus-5.5", at: "2026-12-06T12:00:00Z" }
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
| Source rules (identifiers and syntax: R6 today, R7 `export *`, R8 selectors, R9) | `scripts/arch/source-rules.ts` |
| Size budget R10, its exceptions | `scripts/arch/size-budget.ts`, `scripts/arch/baseline/size-exceptions.json` |
| Baselines | `scripts/arch/baseline/dependency-rules.json`, `scripts/arch/baseline/size-budget.json` |
| Baselines only go down; approved raises | `scripts/arch/ratchet.ts`, `scripts/arch/baseline/approvals.json` |
| What counts as an accepted decision | `scripts/arch/decisions.ts` |

# Baseline (commit of this page)

The table the refactor drives to zero. Module rules count violating import edges ("from → to"); the
identifier rules and R10 count files. Rules for folders that do not exist yet (daemon `contexts/`,
`adapters/`; desktop `features/`, `daemon/`) are written for the to-be paths and start applying as code
moves there; where today's code has an equivalent, a rule for it is listed with "today".

| # | Rule (name in the output) | Checks | Baseline |
|---|---|---|---|
| R1 | `R1-no-value-cycles` | import cycles through value imports (type-only and dynamic imports don't count), all packages | **17** (was 18 before the Master of 2026-12-21; 23 before L16c) |
| R1 | `R1-no-dynamic-import` | a dynamic `import()` in any source file without a valid `arch-exception` | **23** (9 files: `main.tsx`, `dev/perf-hook.ts`, `TabGroupPane.tsx`, `FileIcon.tsx`, syntax highlighting ×3, `native-file-drop.ts`, `ui-zoom.ts`); approved by the person ([decision](../decisions/refactor-rule-baselines.md)); one exception, `features/feedback/model/overlay-loader.ts` ([decision](../decisions/feedback-tool-on-demand.md)) |
| R1 | `R1-no-injected-callbacks` | an exported function that stores a function-typed parameter in a module-level `let` (a callback slot filled at run time) without a valid `arch-exception` | **9** (`setTabScopeResolver`, `setTabSetResolver`, `onPoppedOutSelect`, `handleSessionPicks`, `setWorkflowsLeaveGuard`, `setProjectNameLookup`, `setWorkspaceEditApplier`, `onLspEvent`, `setLogFilter`); approved by the person ([decision](../decisions/refactor-rule-baselines.md)) |
| — | `arch-exception-names-accepted-decision` (error) | an `// arch-exception:` comment naming a missing or not accepted decision | 0 |
| R2 | `R2-protocol-imports-nothing`
 | `packages/protocol` importing `apps/`, `scripts/` or another package | 0 |
| R3 | `R3-claude-sdk-only-in-adapter` | `@anthropic-ai/claude-agent-sdk` imported outside `daemon/src/adapters/claude/`; today's adapter files allowed: `claude-*.ts` (catalog, control, executable, history, turn, …) and `live-claude-queries.ts` | **7** (`ask-user-question`, `commit-message-generator`, `handlers/chat-status-handlers`, `step-path-guard`, `thread-title`, `usage-limits`, `workflow-suggestions`) |
| R3 | `R3-adapters-keep-sdk-types-inside` | an adapter (`adapters/`, today's adapter files) re-exporting the SDK, exporting a name imported from it, or exporting a type or interface built from its types | 0 (the two leaks, `ControlLaunch` and `StepOptions`, were fixed first: [decision](../decisions/refactor-rule-baselines.md)) |
| R3 | `R3-codex-app-server-only-in-adapter`
 | the Codex app-server client (`codex-app-server-rpc.ts`, `-events.ts`; to-be `adapters/codex/` internals) used outside `codex-app-server*.ts` / `adapters/codex/` | 0 |
| R4 | `R4-contexts-not-into-app-or-transport` | `daemon/src/contexts/*` importing `app/` or `transport/` | 0 (no `contexts/` yet) |
| R4 | `R4-contexts-through-index` | a context importing another context other than through its `index.ts` | 0 (no `contexts/` yet) |
| R5 | `R5-desktop-daemon-imports-no-store-or-feature` | `desktop/src/daemon/` — today `daemon-connection.ts` — importing a store, `features/` or `components/` | **7** (`session-store` and 6 stores; was 8 before the Master of 2026-12-21, 9 before L16) |
| R6 | `R6-only-feature-api-requests` | importing the to-be `desktop/src/daemon/request.ts` outside `features/*/api/` | 0 (no `daemon/` yet) |
| R6 | `R6-harnessRequest-only-in-feature-api` (today) | files importing `harnessRequest` outside `features/*/api/` and the daemon layer | **104** files |
| R4 | `R4-outside-contexts-through-index` | daemon code outside `contexts/` importing a context other than through its `index.ts` ([decision](../decisions/refactor-rule-baselines.md)) | 0 |
| R7 | `R7-features-through-index` | a feature importing another feature other than through its `index.ts` | 0 (no `features/` yet) |
| R7 | `R7-outside-features-through-index` | code in `apps/desktop/src` outside `features/` importing a feature other than through its top-level `index.ts` ([decision](../decisions/refactor-rule-baselines.md)) | 0 |
| R7 | `R7-shared-imports-no-feature` | `desktop/src/shared/` importing `features/`, `components/` or a store | 0 |
| R7 | `R7-no-export-star-in-index` | `export *` (or `export * as`) in an `index.ts` under `features/`, `contexts/` or `shared/` | 0 |
| R8 | `R8-stores-do-not-import-stores` | a store (`session-store.ts`, `stores/*-store.ts`, `features/*/model/*-store.ts`) importing another store, type-only included | **23** |
| R8 | `R8-cross-store-reads-only-in-selectors` | a file in `features/<x>/model/` other than a store or `selectors.ts` importing a store outside `features/<x>/model/` | 0 (no `features/` yet) |
| R8 | `R8-selectors-read-only` | `features/*/model/selectors.ts` importing from a store anything but readers (`get*`, `use*`, `subscribe*`, `select*`, `is*`, `has*`, `find*`, `all*`, `when*`) or types | 0 (no `features/` yet) |
| R9 | `R9-localStorage-only-in-persistence` | files mentioning `localStorage` outside `desktop/src/shared/persistence/` | **28** files |
| R10 | size budget | non-test source over 400 lines in `apps/desktop/src/components`, over 600 elsewhere; a breach fails | **33** files (may not grow); exceptions: 0 |

The exact entries are in the baseline files. `bun run arch:check` prints the current count next to the
baseline for every rule.

# Run it locally

```bash
bun run arch:check      # all checks, about 12 s; the same step CI runs after typecheck
bun scripts/arch/rules.ts          # dependency and source rules only
bun scripts/arch/size-budget.ts    # R10 only
bun scripts/arch/ratchet.ts        # baselines against development only
```

A failure lists each new violation with the rule's fix. Fix the code; never add a new violation to a
baseline to get past the check (AGENTS.md, "The architecture rules").

# Baselines only go down

[Decision](../decisions/refactor-rule-tightening.md). `scripts/arch/ratchet.ts` (part of `arch:check`)
compares the baselines in the working tree with those at the branch's merge base on `development`
(`github/development` or `origin/development`; on `development` itself, the previous commit; `ARCH_BASE`
overrides). It fails when:

- a rule gains an entry, disappears from the baseline, or drops from `error` to `warn`;
- a file enters the size baseline or its recorded line count grows.

**Moves are followed** (accepted by the person 2026-12-06). A file git sees as renamed between the base
and the working tree (`git diff --find-renames`, git's default 50% similarity) keeps its known entries
and its size count under its new path: the ratchet, `rules.ts` (check and `--update`) and
`size-budget.ts` map the baseline's old paths to the new ones before comparing, including a dynamic
import's `@/` specifier of the moved module. Counts and new keys still fail as before: a moved file that
gains a violation fails, and so does an importer that now reaches the moved file in a way a rule forbids.
A copy (the original stays) or a move rewritten past the threshold is a new file, and its entries are new.
Git sees a move once the new path is tracked (`git mv`, or staged). Tests: `scripts/arch/ratchet.test.ts`.

**Merged renames are followed too** (accepted by the person 2026-12-06). A move can land before the base:
made on a parallel branch and merged while another branch wrote a baseline entry under the old path. Then
a baseline path (in any baseline: dependency rules, source rules with TP1–TP3, sizes) that the working tree
no longer has is read under the path git's history renamed it to (`git log -M`, through every later rename),
on the base side and the working tree's side alike, by the same helper (`followRulesToTree`,
`followSizesToTree` in `ratchet.ts`). Counts and new keys still fail as before; a path that went without a
rename stays as it is and drops out as fixed. Tests: `scripts/arch/ratchet-merged.test.ts`.

When a change removes known violations, the check says so ("N fixed"). Lock the gain in, in the same
change:

```bash
bun run arch:baseline   # rewrites both baseline files from today's code; refuses to add anything
```

Update the table above when a count changes.

**Raising a baseline needs the person's approval**, and only for a rule: the agent stops and asks, and
if the person agrees, the approval is recorded in `scripts/arch/baseline/approvals.json` as one entry
naming the rule, exactly what it allows (`keys` to add, `initial` with a `count` for a new rule's first baseline,
`removed` to delete a rule, `severity` to drop to `warn`), an accepted decision and the reason. A
decision is accepted when its file in `docs/decisions/` has `type: Decision`, `status: stable` and a
"# Decision" section starting with `Accepted <YYYY-MM-DD>`. The size baseline is never raised; a file
over budget goes through the exceptions list (R10 below).

# Exceptions in code

A dynamic `import()` or an injected callback is allowed in a file that carries

```ts
// arch-exception: docs/decisions/<file>.md
```

naming an accepted decision (as for approvals above). The check reads every such comment: one that names
a missing or not accepted decision fails at severity `error`. Adding one needs the person's decision
first.

# Turn a rule into an error

When a rule's baseline reaches 0:

1. In `.dependency-cruiser.cjs` (module rules) or in `SOURCE_RULES` of `scripts/arch/source-rules.ts`
   (source rules), change the rule's `severity` from `'warn'` to `'error'`.
2. Run `bun run arch:check`. A rule at `error` fails on every violation, baseline or not, and
   `--update` refuses to record violations of it.
3. Mark the rule "error" in the table above.

A "today" rule (R3's allow-list, R5 on `daemon-connection.ts`, R6 on `harnessRequest`) is deleted once
the code it guards has moved to the to-be folder and the to-be rule covers it. R10 has no severity: it always fails
on a breach. A file leaves its baseline when it is split under budget (along a real seam, never at an
arbitrary line) and `arch:baseline` is run. The only other way past the budget is an entry in
`scripts/arch/baseline/size-exceptions.json` (`file`, `maxLines`, `decision`, `reason`) naming an accepted
decision, added only with the person's approval; an entry whose decision is missing or not accepted
fails the check.

# R11: the desktop event bus is typed

**R11** ([decision](../decisions/refactor-rule-tightening.md), item 4). The bus plan step L15 built
(`apps/desktop/src/daemon/events.ts`) must satisfy:

- one event map, `DaemonEvents`, from event name to payload type, derived from the protocol's
  notification types in `packages/protocol` (no hand-copied shapes);
- subscribing is `on<E extends keyof DaemonEvents>(event: E, handler: (payload: DaemonEvents[E]) => void): () => void`;
  no `string` event names, no `any` or `unknown` payloads, no untyped `emit(name, ...args)`;
- publishing is reachable only from `apps/desktop/src/daemon/`;
- no second bus: no `EventTarget`, emitter library or string-keyed listener map for daemon events
  elsewhere.

Checked since L15 (both source rules at severity `error`, baseline 0):

| Check | Where |
|---|---|
| An unknown event name, a string that is not an event name, another event's payload, a handler typed for another payload, and a handler whose payload is `any` or `unknown` do not compile | `apps/desktop/src/daemon/events.typecheck.ts` (`@ts-expect-error` lines), run by `bun run typecheck` |
| `R11-publish-only-from-daemon`: `publish` imported (named, aliased, namespace, re-exported) from `daemon/events.ts` outside the daemon layer (`daemon/`, today also `daemon-connection.ts`) | `scripts/arch/source-rules.ts` |
| `R11-one-daemon-event-bus`: `new EventTarget`, a class extending `EventTarget`, or an emitter package (`events`, `mitt`, `eventemitter3`, `nanoevents`, `tiny-emitter`) outside `daemon/events.ts` | `scripts/arch/source-rules.ts` |

Not seen by the rule: a string-keyed listener map written by hand. Today `daemon-connection.ts` keeps one
for terminal output (`terminalOutputListeners`); it moves onto the bus with the terminals' events.

# R12: a pane acts on its project

**R12** ([decision](../decisions/projects-open-as-panes.md), follow-up decisions of 2026-12-05, accepted
by the person at the baselines below). A pane's project and the tabs it shows are never worked out from
the tab in front; a pane's tools read the pane's own state, not the window's current workspace; windows
are not fixed to a folder; windows are made in one place. What a pane's tools act on (the tools' folder:
the folder of the pane's project's thread last in front, [project panes](../specs/project-panes.md#the-tools-folder))
may follow the tab in front: that is allowed and not caught. In `bun run arch:check` since the rules
commit of the [project panes plan](plan/project-panes.md), before any of its leaves; the baseline entries
are recorded in `scripts/arch/baseline/approvals.json` naming the decision. Counts measured on
`development` at `7228b398` ([as-is map](as-is/panes-and-windows.md)).

| # | Rule (name in the output) | Checks | Baseline | Goes to 0 at |
|---|---|---|---|---|
| R12 | `R12-no-front-tab-context` | an identifier `resolvePaneContext`, `usePaneSet`, `usePaneContext`, `paneTabSet`, `startTabSetOf`, `startTabSet`, `workspaceSet`, `NO_PROJECT_SET`, `setTabSetResolver`, `usePublishPaneWorkspace` or `useOpenPaneWorkspaces` in `apps/desktop/src`: a pane's project or tab set worked out from its tabs, and its copy kept in sync by an effect | **8** files; **0** and `error` since plan leaf P9 | plan leaf P9 (contract) |
| R12 | `R12-pane-tools-read-pane-project` | in `components/tab-layout/`, `components/right-sidebar/` and the to-be `features/layout/`: an identifier `activeWorkspaceId`, `sidebarWorkspaceId`, `focusedWorkspaceId`, `paneSidebarWorkspaceId` or `focusedPaneSidebarKey` (a tab's own folder, `tabWorkspaceId`, stays allowed: the tab and the drawer use it) | **6** files (`TabGroupPane`, `pane-split-commands`, `terminal-commands`, `use-tab-keyboard`, `workspace-tab-model`, `UsageLimitsSegment`) | 6 → 1 by P4, P8c and P9; the last, `workspace-tab-model`, with the window's front workspace: **0** and `error` since plan leaf A4 |
| R12 | `R12-windows-not-fixed-to-a-folder` | the identifier `WINDOW_WORKSPACE_ID` in `apps/desktop/src` | **3** files (`window-role.ts`, `WorkspaceWindow.tsx`, `session-store.ts`); **0** and `error` since W5 | W5 (done) |
| R12 | `R12-one-window-factory` | `new WebviewWindow(` in `apps/desktop/src` outside the one module that makes windows (today `lib/workspace-window.ts`, to-be `features/layout/windows`) | **1** file (`lib/dashboard-window.ts`); **0** and `error` since W1 | W1 (done) |

Also, without a new rule: `R1-no-injected-callbacks` went from 9 to 7 when `setTabSetResolver` (P9) and
`setTabScopeResolver` (W3a) went; `R8-stores-do-not-import-stores` lost `session-store` → `sidebar-store` when
the right sidebar's front workspace went (A4); `R1-no-injected-callbacks` went from 7 to 6 when the old
pop-outs' `onPoppedOutSelect` went (W5); `R8-stores-do-not-import-stores` went from 10 to 8 when session-store stopped
importing the layout stores (P1a), and `R1-no-dynamic-import` from 23 to 16 when the profiling hook's imports
became static (P1b). `R1-no-dynamic-import` went from 16 to 15 when the feedback tool moved into `features/feedback/`: `main.tsx`'s
dev import went, and the feature's one on-demand import carries an accepted exception
([decision](../decisions/feedback-tool-on-demand.md)).

**One exception** (accepted by the person 2026-12-06, the decision's follow-up section):
`R12-no-front-tab-context` does not count `apps/desktop/src/features/layout/model/layout-migration.ts` when
that file carries `// arch-exception: docs/decisions/projects-open-as-panes.md` and the decision is accepted.
The saved-layout migration reads the old front tab once, as the spec says. The comment has no effect on R12
in any other file, and an exception naming a missing or unaccepted decision still fails
(`arch-exception-names-accepted-decision`) and does not exempt the file. Tests:
`scripts/arch/source-rules.test.ts`.

All four are identifier scans in `scripts/arch/source-rules.ts` (any identifier: a name, a property
name, a declaration), counted per file, at severity `warn` with the baseline, to be flipped to `error`
at 0. Each was tried against a throwaway violation (a new file using one of its identifiers fails
`bun run arch:check`; a tools'-folder helper that follows the front tab passes). What they do not see: a
pane tool that gets the front tab's folder or the window's workspace through a prop or a helper of
another name. Reviewers check the props of the header, `+`, pins and sidebar against the spec; the
pane's value reaches them as one `pane` ([plan](plan/project-panes.md), leaf P3).
# TP1–TP3: thread place

Accepted by the person on 2026-12-05 with these baselines ([decision](../decisions/projects-open-as-panes.md),
"Follow-up decisions"; [plan](plan/thread-place.md)): a thread's host, folder and project are read only
through the threads feature. TP1 and TP2 run in `arch:check` at severity `error` (both reached 0)
(first baselines recorded in `scripts/arch/baseline/approvals.json`); TP3 runs at `warn` from 2026-12-06.
Measured at 7228b398.

| # | Rule (name in the output) | Checks | Where | Baseline |
|---|---|---|---|---|
| TP1 | `TP1-thread-place-only-in-threads` | in `apps/desktop/src` outside `features/threads/`, a read (`thread.hostId`) or destructuring (`const { cwd } = thread`, a destructured parameter) of `hostId`, `folderId` (`workspaceId` before R1b), `cwd` or `projectId` on a value whose type is, or is a union with, `ThreadRecord` or `SessionInfo`; counted per file | `scripts/arch/type-rules.ts` (type-aware: one TypeScript program over `apps/desktop/tsconfig.json`, a few seconds) | **0**, severity `error` since it reached 0 (was 43 files when accepted) |
| TP2 | `TP2-thread-project-only-from-threads` | in `apps/desktop/src` outside `features/threads/` and `lib/session-project.ts` itself, an import or re-export of `projectOfSession` (named, aliased, namespace, bare) | `scripts/arch/source-rules.ts` | **0**, severity `error` since E3a deleted `lib/session-project.ts` (was 3 files) |
| TP3 | `TP3-retired-workspace-names` | a name the rename table retires (its meaning-1 rows: `Workspace`, `workspaceId`, `allWorkspaces`, … as the folder record) or a `_harness/workspaces/` method string, in any source file; counted per file and name. Every file counts: a tab layout's key is `layoutKey` since V1, so the layout files are no longer left out (the person's decision, 2026-12-07) | `scripts/arch/source-rules.ts`, names from `scripts/arch/retired-names.ts` reading `scripts/codemods/workspace-rename-table.json` | **7** file-and-name pairs (939 when it landed); 0 after R3, then `error`; **0** and `error` since V1c (after R3) |

Not seen by the rules:

- **TP1 counts a field only when a thread type declares it**: the property read is declared by
  `ThreadRecord` or `SessionInfo` (through a `Pick` or a type extending them too), not merely found on a
  type whose text mentions one. Accepted by the person on 2026-12-06 as the accepted wording's meaning;
  it took out two false matches (a props object holding threads beside its own `hostId`, and the host of
  a `sessionsChanged` payload).
- **TP1 sees the type at the read.** A thread passed on as a loosely typed value (`any`, `unknown`, a
  structural type of its own) and read there is not counted; that is a dodge, and reviewers look for it.
  `*.typecheck.ts` files (compile-time type tests) are left out.
- **The threads feature's entry loads without a browser**, so pure modules and their tests can use its
  pure parts (`placeOfThread`, `projectOfThreadIn`) through `@/features/threads`, as R7 asks.
  `apps/desktop/tests/threads-index-bare.test.ts` imports it in a bare process; code on its import path
  reads no `window`, `document` or `localStorage` and starts nothing at module load (start-up wiring
  goes to `main.tsx`).
- **TP2 sees `projectOfSession` only.** Another copy of the folder-to-project lookup
  (`allWorkspaces().find(...)` → `projectId` on a thread's folder) is not detected; with E3 the feature's
  `projectOfThread` is the only way, and the lookup is deleted.
- **TP3 counts pairs, not occurrences**: a file that already uses a retired name may use it more
  without failing; the count drops when a file stops using a name.
- **TP3 has no layout-file exception** (decided by the person on 2026-12-07): `workspaceId` in the tab-layout
  files was a layout key and not counted until the pane lane named every one `layoutKey` (V1b, V1c); the
  exception is gone, so a folder-meaning `workspaceId` there now fails like anywhere else
  (`scripts/arch/source-rules.test.ts`).
- **TP3 leaves the LSP's own word** (decided by the person on 2026-12-06, the rename table's meaning 3:
  LSP terms stay): a key of an LSP capability object, an object literal assigned to a variable named
  `LSP_*CAPABILITIES` (`LSP_CLIENT_CAPABILITIES = { workspace: { ... } }`), is not counted. The same name
  anywhere else is; `scripts/arch/source-rules.test.ts` checks both.
- **The daemon is not covered**: its 84 reads of a record's `workspaceId` and `cwd` in 15 files wait for
  `contexts/threads`, where "only the threads context" has a folder to name.

# What is not encoded

- **Source rules read syntax, not types.** R6 (today) catches named, aliased and namespace imports and
  re-exports of `harnessRequest` from `daemon-connection.ts`; R9 catches the identifier or string
  `localStorage`. A known file that adds more uses does not fail; the count is per file.
- **R8 tells a reader from a writer by its name.** A selector module may import `get*`/`use*`/… from a
  store; a writer named like a reader would pass. Name writers as writers.
- **R6's to-be rule assumes the request function lives in `apps/desktop/src/daemon/request.ts`.**
  Rename the path in `.dependency-cruiser.cjs` if the reference implementation picks another file.
- **R10 leaves translation tables out** (`apps/desktop/src/i18n/`) through the `exemptPaths` entry in
  `size-exceptions.json`, which names the person's [decision](../decisions/refactor-rule-baselines.md):
  until they are split per feature under `features/`, then they come back under R10. Tests, fixtures and
  `.d.ts` files are not source and are not counted.
- **Hidden dependencies are found by shape.** `R1-no-injected-callbacks` sees a function-typed parameter
  (a function type, a union with one, or a local alias or interface of callbacks) stored in a
  module-level `let`. A callback type imported from another file, a slot that is an object property, or
  a registry `Map` is not detected; reviewers look for them.
- **SDK types can still leave an adapter through a function's signature.** R3 catches the files that
  name the type to use it; the adapter boundary types come with the `AgentPort` work.
- **The ratchet sees counts, not rule definitions.**
 Narrowing a rule's pattern lowers its count without
  tripping the ratchet. Rule definitions change only with the person's agreement and are reviewed as such.
- **R1 baselines edges, not cycles.** A known edge stays allowed even if the cycle around it changes; a
  new edge that closes a cycle fails.
- dependency-cruiser parses with TypeScript 6 (root dev dependency): it does not support TypeScript 7,
  which the packages use for typechecking.

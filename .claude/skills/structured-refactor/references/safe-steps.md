# Phases 4–5: plan and execute in small, reversible steps

## Mikado Method (the plan)

1. Write the goal at the top of a graph file (e.g. `docs/refactor/<goal>.md`, a Mermaid graph).
2. Try the goal naively. Note what breaks; each break is a prerequisite node under the goal.
3. **Revert.** Repeat for each prerequisite until the leaves can be done without breaking anything.
4. Implement leaves first, one per branch, and tick them off in the file. The file is the state —
   resume from it, not from memory.

```mermaid
graph TD
  G[Goal: chat state owned by the chat store] --> A[Move draft fields out of session-store]
  G --> B[Route composer through chat-store selectors]
  A --> C[Add chat-store draft API (expand)]
  B --> C
```

## Named moves

- **Refactoring catalogue** (Fowler): Move Function, Extract Function/Module, Inline, Rename,
  Introduce Parameter Object, Replace Conditional with Polymorphism… Name the move in the commit.
- **Strangler Fig**: build the new module beside the old, route callers over one at a time, delete
  the old when nothing calls it.
- **Branch by Abstraction**: (1) put an interface in front of the old code, (2) move callers onto the
  interface, (3) add the new implementation behind it, (4) switch, (5) delete the old. Each is a
  separate, green commit.
- **Parallel Change (expand/contract)**: add the new field/message/API, migrate every consumer,
  remove the old. Use it for every contract and store-shape change.

## Codemods for mechanical changes

Moves, renames and import rewrites across many files go through a script, committed with the change:

```ts
// ts-morph: move a module and fix every import
import { Project } from 'ts-morph'
const project = new Project({ tsConfigFilePath: 'tsconfig.json' })
project.getSourceFileOrThrow('src/session-store.ts').move('src/features/sessions/model/store.ts')
await project.save()
```

jscodeshift suits pattern rewrites (call sites, JSX). Review the script, not 80 hand edits.

## Each step's gate

- Characterization tests, typecheck, unit tests and boundary rules pass.
- No behaviour change; screenshots match where the UI is touched.
- Another reviewer (a second agent with the SKILL.md checklist, or the person) checks it against the
  to-be diagram and ADRs before merge.
- If the step surprised you, revert and add a Mikado prerequisite; don't patch forward.

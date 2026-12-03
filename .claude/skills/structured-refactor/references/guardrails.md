# Phases 3 and 6: encode the rules, keep them

## Fitness functions

An architecture fitness function is an automated, objective check of an architectural property
(Building Evolutionary Architectures). Write one per rule in the to-be design.

## Dependency rules in CI

dependency-cruiser example (`.dependency-cruiser.cjs`):

```js
module.exports = {
  forbidden: [
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'protocol-imports-nothing', severity: 'error',
      from: { path: '^packages/protocol' }, to: { path: '^(apps|packages/(?!protocol))' } },
    { name: 'stores-do-not-import-stores', severity: 'warn',
      comment: 'Cross-store reactions go through the coordinator (see ADR store-ownership).',
      from: { path: 'src/stores/([^/]+)' }, to: { path: 'src/stores/(?!$1)' } },
    { name: 'features-through-index', severity: 'warn',
      comment: 'Import a feature only through its index.ts.',
      from: { path: 'src/features/([^/]+)/' }, to: { path: 'src/features/(?!$1)[^/]+/(?!index)' } }
  ]
}
```

Alternatives: eslint-plugin-boundaries (errors in the editor), tsarch / ArchUnitTS (rules as unit
tests), Nx module boundaries (only with Nx), knip (unused exports and files).

**Baseline first**: start rules as warnings with the current violations recorded (e.g.
`depcruise --output-type baseline`), so only new violations fail. Turn each rule into an error when
its baseline reaches zero.

**Put the fix in the message**: a rule's `comment` should say what to do instead, with the ADR it
comes from. Agents read lint output and follow it.

## Budgets

File size (e.g. 400 lines for UI, 600 for services), function length, fan-out of a module. Fail new
breaches; record existing ones in a baseline.

## Living architecture docs

- C4 diagrams, glossary, context map, rules and ADRs live in the repo and change in the same PR as
  the code they describe.
- AGENTS.md stays a short map that points to them, not a manual.
- A reference implementation per kind of module (one feature slice, one port/adapter) is what agents
  are told to imitate.
- Periodically, have an agent scan for drift from the rules and open small conformance PRs, and
  re-measure hotspots.

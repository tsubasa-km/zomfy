# Refactor

The whole-codebase refactor, phase by phase, as the [research note](../research/refactoring-approach.md) and the `structured-refactor` skill lay out.

Where the work lands: from 2026-12-04 every refactor leaf branches from and merges into
`refactor/integration` (cut from `development` at `7cc9649`, after L1–L7), not `development`, so a
release from `development` never carries a half-done step. `development` is merged into
`refactor/integration` regularly, and `refactor/integration` goes back into `development` (with
`git merge --no-ff`) when a goal of the [plan](plan/) is complete and the person agrees.

* [As-is maps](as-is/) - phase 1: measurements, C4 diagrams, component maps, client state, event catalogue and glossary candidates of the code as it is
* [To-be design](to-be/) - phase 2: the target structure and the draft decisions it rests on
* [Refactor rules in CI](rules.md) - phase 3: rules R1–R10 as CI checks, today's violation count per rule, how to run them and how to turn a rule into an error
* [Plan](plan/) - phase 4: Mikado graphs per goal, starting with the threads store
* [Baseline](baseline.md) - phase 0: the characterization suites that pin the desktop stores and selectors and the daemon's protocol stream, how to run them, and the breaks they caught

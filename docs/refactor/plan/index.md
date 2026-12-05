# Refactor plan

Phase 4 of the refactor: one Mikado graph per goal, found by trying the goal on a throw-away branch, ordered into small branches. Each file is the state of its goal; tick leaves off there as they merge.

* [features/threads/ owns thread records and transcripts](threads-store.md) - the first goal: what broke when tried naively, the graph down to green leaves, their order and the branches and workers it takes

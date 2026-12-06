# Refactor plan

Phase 4 of the refactor: one Mikado graph per goal, found by trying the goal on a throw-away branch, ordered into small branches. Each file is the state of its goal; tick leaves off there as they merge.

* [features/threads/ owns thread records and transcripts](threads-store.md) - the first goal: what broke when tried naively, the graph down to green leaves, their order and the branches and workers it takes
* [A split area opens a project (panes and windows side)](project-panes.md) - agreed: points 2-6 of the projects-open-as-panes decision as a graph of small named leaves, behaviour-preserving steps first, then the behaviour changes behind the draft specs, with checks, R12 rules and what it needs from thread-place
* [A thread states its project, host and folder; Workspace is renamed](thread-place.md) - data side of the projects-open-as-panes decision: the as-is with every reader measured, the record design and migration, the Workspace rename's size and order, proposed rules TP1–TP3
* [W0: the Workspace rename table](workspace-rename.md) - every name that says workspace classified (folder record, pane or window, LSP/Orca word) with its new name, the decisions it needs and the TP3 rule it sets up

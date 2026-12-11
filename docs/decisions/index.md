# Decisions

* [Adopt OKF for the docs](adopt-okf.md) - the docs are an Open Knowledge Format bundle that people and agents read before working
* [One Cloudflare Worker for bots and the phone relay](one-relay-worker.md) - the bots connector and the phone relay are one self-deployed Worker with one Durable Object
* [Refactor: one word per thing](refactor-vocabulary.md) - thread, workspace (split area), worktree/folder, forge, and the other renames
* [Refactor: the daemon as contexts with ports and adapters](refactor-daemon-structure.md) - wiring-only composition root, explicit handler deps, AgentPort and TextModel
* [Refactor: the desktop as feature folders with a daemon API and an event bus](refactor-desktop-structure.md) - features/<context>/{ui,model,api}, daemon/ publishes events, no harnessRequest in components
* [Refactor: one owner per piece of client state](refactor-client-state.md) - split session-store, transcripts in their own store, one store mechanism
* [Refactor: the protocol as per-context modules changed by expand/contract](refactor-protocol.md) - per-context protocol modules, expand/contract, unused items removed
* [Refactor: how the dependency rules are enforced](refactor-enforcement.md) - rules in CI as warnings with a baseline, dependency-cruiser or our own checker
* [Refactor: what to restructure first](refactor-order.md) - desktop state first, then the daemon API, the daemon root and ports, the protocol and renames
* [Refactor: stricter architecture rules](refactor-rule-tightening.md) - baselines only go down, cross-store reads only in selectors, no export *, no SDK types out of adapters, exceptions only through accepted decisions
* [Refactor: first baselines of the hidden-dependency rules, translation tables outside R10, and R7 for code outside features](refactor-rule-baselines.md) - the person approved 23 dynamic imports and 9 run-time callbacks as first baselines; SDK type leaks fixed; i18n exempt from R10 until split per feature; R7 covers code outside features
* [Projects open as panes: a project has its threads, a pane opens a project, and the word workspace goes away](projects-open-as-panes.md) - a split area is a project pane with a header row whose tools act on its project; tabs of any project may sit in it; every window is splittable
* [The feedback tool's UI loads on demand from one place in its feature](feedback-tool-on-demand.md) - one dynamic import() in features/feedback/model/overlay-loader.ts carries the exception; the feature's index exports only light parts

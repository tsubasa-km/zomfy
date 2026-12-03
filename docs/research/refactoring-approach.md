---
type: Research
title: "Refactoring Zomfy as a whole"
description: "Where Zomfy's structure has drifted, how human engineers plan a refactor of this kind, what is known about coding agents doing it, and the process Zomfy will follow."
status: draft
tags: [architecture, refactoring, process]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Research: refactoring Zomfy as a whole

Status: research and a proposed process, 2026-12-03. No product code was changed. The `structured-refactor`
skill (`.claude/skills/structured-refactor/`) carries the process in a form agents follow.

Question: Zomfy was built in about six weeks (992 commits since 2026-10-21) almost entirely by coding
agents working through many small requests. It feels like a pile of local optimisations. How should a
whole-codebase refactor be planned and run so that the structure is designed the way human engineers
design it, with established models and diagrams, and agents do the bounded, checkable work?

# Where Zomfy stands (measured 2026-12-03)

Non-test TypeScript:

| Package | Lines | Files |
|---|---|---|
| `apps/desktop/src` | ~88,400 | 626 |
| `packages/daemon/src` | ~33,000 | 195 |
| `apps/relay/src` | ~8,500 | 41 |
| `packages/protocol/src` | ~6,500 | 41 |
| `apps/mobile` | ~4,200 | 33 |
| `packages/relay-contract/src` | ~1,800 | 18 |

Modules everything leans on (fan-in = files importing it):

| Module | Size | Fan-in | Commits in the last 60 days |
|---|---|---|---|
| `apps/desktop/src/session-store.ts` | 1,131 lines | 240 of 626 desktop files | 71 |
| `apps/desktop/src/daemon-connection.ts` | 830 lines | 135 | 52 |
| `packages/daemon/src/harness-agent.ts` | 1,249 lines, 84 imports | 4 | 97 (the most changed file) |
| `apps/desktop/src/stores/settings-store.ts` | — | 54 | 32 |

Other churn hotspots (commits in 60 days): `ThreadView.tsx` 47, `App.tsx` 45,
`NativeChatComposer.tsx` 43, `protocol/src/index.ts` 41, `claude-turn.ts` 41 (1,113 lines),
`protocol/src/sessions.ts` 35, `TabGroupPane.tsx` 34, `workflow-engine.ts` 33 (1,294 lines).

Reading: features have been added by extending a few central files rather than by adding modules
with their own boundaries. A large store imported by 40% of the desktop, and a daemon file that
imports 84 modules, are where meaning from many features meets. Import cycles were not measured
(running madge was not permitted at the time); measure them in phase 1.

A known naming split shows a missing glossary: the code's `Workspace` is a folder or worktree, while
the person calls a split pane a "workspace".

# How human engineers approach it

| Purpose | Technique | Use in Zomfy |
|---|---|---|
| See the whole | **C4 model**, diagrams as code (Structurizr DSL or Mermaid) | Context, Container (daemon, desktop, relay, mobile, protocol), Component diagrams, as-is and to-be |
| Find real dependencies | **dependency-cruiser** / **madge** graphs | Cycles, stores importing stores, layer violations; the same config becomes CI rules |
| Find boundaries of meaning | **DDD strategic design**: bounded contexts, context map, ubiquitous language | Glossary; candidate contexts such as Sessions & Agents, Worktrees & Git, Chat & Mentions, Layout, Workflows, Remote & Relay, Release |
| See the flows | **Event Storming** (done as a document) | Every daemon event and the store updates it triggers; shows duplicate reactions and state with no single owner |
| Choose what to fix first | **Hotspots** (churn x complexity) and **change coupling** (Tornhill, code-maat) | The table above, refined with complexity and co-change data |
| Target shape | **Ports and adapters** for the daemon; **feature slices** (Feature-Sliced Design or `features/<x>/{ui,model,api}`) for desktop; **one owner per piece of state**, derived state in selectors; **protocol as a logic-free contract** | Per-agent translation lives in adapters; stores do not import stores |
| Change safely | **Characterization (golden-master) tests**, **Strangler Fig**, **Branch by Abstraction**, **Parallel Change** (expand/contract), **Mikado Method**, Fowler's refactoring catalogue, **codemods** (ts-morph, jscodeshift) | Each step is a named refactoring; mechanical moves are scripted |
| Keep it from decaying | **Fitness functions**, dependency rules in CI (dependency-cruiser, eslint-plugin-boundaries, tsarch), size budgets, **ADRs** | Rules start as warnings with a baseline of known violations and become errors as they reach zero |

# What is known about agents doing this

- Multi-file refactoring is hard for agents: 22% solved against 87% for humans in RefactorBench
  (ICLR 2025, [arXiv 2503.07832](https://arxiv.org/abs/2503.07832)). The main failure was losing
  track of state; an explicit state representation helped by 43.9%.
- Agent-written code grows more bloated and coupled as models get stronger, and neither correctness
  nor detailed prompts prevent it; the authors call for explicit architectural foresight
  ([arXiv 2605.02741](https://arxiv.org/abs/2605.02741), preprint).
- Agents copy the patterns already in a repository, uneven ones included, so a messy codebase gets
  messier unless rules are enforced mechanically
  ([OpenAI, Harness engineering](https://openai.com/index/harness-engineering/)).
- LLM refactorings are often unsafe when done by hand-editing; the same changes through tested
  refactoring engines were safe ([arXiv 2411.04444](https://arxiv.org/abs/2411.04444), preprint).
- What works: people fix the rules and the process, agents execute against a mechanical judge
  ([Anthropic, AI code migration](https://claude.com/blog/ai-code-migration)); guides before the
  change and sensors after it ([Böckeler, Harness engineering](https://martinfowler.com/articles/harness-engineering.html));
  a reference implementation agents imitate
  ([Thoughtworks Radar](https://www.thoughtworks.com/radar/techniques/anchoring-coding-agents-to-a-reference-application));
  narrow, test-gated migrations rather than open-ended "improve the architecture" prompts (Airbnb,
  Google [arXiv 2504.09691](https://arxiv.org/abs/2504.09691)).

The full source list, with how solid each source is, is in the skill's `references/sources.md`.

# The process Zomfy will follow

People own decisions and invariants (boundaries, names, ownership, contracts). Agents own gathering
evidence, mechanical transformation and verification. Deterministic tools (graphs, codemods, tests,
lint rules) keep both honest.

| Phase | Output | Owner |
|---|---|---|
| 0. Baseline | Golden-master tests: daemon message streams, store replay, screenshot baselines; proven to catch a deliberately injected break | Agents write; the person picks scenarios |
| 1. Map the as-is | Dependency graphs, cycle list, hotspot and coupling ranking, as-is C4 diagrams, event catalogue, glossary | Agents generate; the person names what hurts |
| 2. Design the to-be | Context map, to-be C4 diagrams, dependency rules, store-ownership table, protocol change policy, one ADR per decision | The person decides; Claude drafts options with trade-offs |
| 3. Encode rules first | Boundary rules in CI as warnings with a baseline; lint messages that say the fix; one reference feature and one reference daemon port/adapter | Agents write; the person reviews line by line |
| 4. Plan | A Mikado graph per goal in `docs/`, ordered by hotspot value | Agents propose; the person orders |
| 5. Execute | One leaf = one branch = one worker; codemods for moves; adversarial review against a checklist; repeated failures fix the rule, not the code | Agents implement and review; the person merges |
| 6. Lock in | Warnings become errors at zero violations; budgets; recurring conformance PRs; hotspots re-measured | CI and agents; the person owns rule changes |

While the refactor runs, feature work is limited to small fixes, so moves and features do not collide.

Adding dependency-cruiser (or similar) as a dev dependency needs the person's go-ahead, in its own
commit.

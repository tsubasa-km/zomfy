# Phases 0–1: baseline and map the as-is

## Characterization (golden-master) tests

Pin what the code does now, right or wrong, so a refactor can't change it unnoticed (Feathers).

- Services that speak a protocol: record the message stream of scripted scenarios and snapshot it.
- UI state: replay a recorded event log into the stores and snapshot the resulting state.
- Screens: screenshot baselines of key views.
- **Prove the judge works**: inject a small break on purpose; the tests must fail. A judge that
  doesn't catch breakage isn't a judge.

## Dependency graph

- `npx dependency-cruiser --output-type archi src | dot -T svg > deps.svg` for a folder-level view;
  `--output-type err` with rules for violations. madge: `madge --circular --extensions ts,tsx src`.
- Without those tools, a grep-based fan-in count works for a first cut:
  `grep -rl "from '@/session-store'" src | wc -l`.
- Record: cycles, modules with very high fan-in or fan-out, layers importing upward, packages that
  reach into each other's internals.

## Hotspots and change coupling (behavioural analysis)

Hotspot = files that change often **and** are big or complex. They are where refactoring pays.

```bash
# churn per file in the last N days (exclude tests and translations)
git log --since=60.days --name-only --format= -- '*.ts' '*.tsx' | grep -v -E 'test|i18n' | sort | uniq -c | sort -rn | head -30
# size
git ls-files '*.ts' '*.tsx' | grep -v test | xargs wc -l | sort -rn | head -30
```

For change coupling (files always committed together — hidden dependencies the import graph
misses), feed `git log --all --numstat --date=short --pretty=format:'--%h--%ad--%aN' --no-renames`
to code-maat (`-a coupling`). Coupling is neither good nor bad; interpret it.

## C4 diagrams as code

Draw as-is first, then to-be beside it. Mermaid C4 example:

```mermaid
C4Container
  Person(person, "Person")
  System_Boundary(app, "App") {
    Container(desktop, "Desktop", "Tauri + React", "UI, stores")
    Container(daemon, "Daemon", "Bun", "Sessions, agents, git")
    Container(protocol, "Protocol", "TypeScript", "Shared contract")
  }
  System_Ext(agent, "Agent CLIs", "ACP / SDKs")
  Rel(person, desktop, "Uses")
  Rel(desktop, daemon, "WebSocket")
  Rel(daemon, agent, "Runs")
```

Levels: Context (people and outside systems), Container (deployables), Component (modules inside a
container), Code (only where needed). Keep one diagram per level per container; don't mix levels.

## Event catalogue (Event Storming as a document)

A table per flow: trigger (command or outside event) → event → who reacts (handler, store) → state
changed → read models/UI that show it. It exposes duplicate reactions, ordering assumptions and
state with more than one writer.

## Glossary (ubiquitous language)

One table: term, meaning, where in code, where in UI, synonyms to retire. A word that means two
things in two places marks a boundary between contexts, or a rename to plan.

# Phase 2: design the to-be

Offer these as options with trade-offs; the person decides and each decision becomes an ADR.

## Bounded contexts and the context map (DDD strategic design)

- Group the glossary and the event catalogue into contexts where a word has one meaning.
- For each pair of contexts that talk, name the relationship: shared kernel, customer/supplier,
  published language (a shared contract package), anti-corruption layer (a translator that keeps an
  outside model — an agent CLI, a chat platform — out of the core).
- Draw it as a diagram; every arrow is an allowed dependency.

## Services and daemons: ports and adapters (hexagonal)

- Core: domain logic that depends only on interfaces (ports) it defines.
- Adapters: one per outside thing — each agent CLI or SDK, git, the filesystem, the transport to
  clients, a relay, tool servers. Per-provider differences live in adapters, never in the core.
- A layer order inside each context helps agents: Types → Config → Repo → Service → Runtime → UI;
  cross-cutting concerns enter through one provider interface.

## Front-ends: feature slices

- Feature-Sliced Design: `app → pages → widgets → features → entities → shared`; a layer imports
  only lower layers; slices on one layer don't import each other; each slice has a public `index.ts`.
- Lighter: `features/<name>/{ui,model,api}` plus `shared/`; the feature's `index.ts` is its only
  surface. Organise by what the person does, not by technical type.

## State

- One store (or slice) per context; each piece of state has exactly one owner.
- Store only facts that arrive as events; compute everything else with selectors.
- Stores don't import stores; cross-store reactions go through an explicit coordinator or event.
- Produce a table: state → owning store → events that change it → derived selectors.

## Contracts between processes

- The shared contract package holds types and schemas only, depends on nothing, and is versioned.
- Changes go expand/contract (see safe-steps.md), with consumer-driven contract tests between each
  pair of processes.

## ADR template

```markdown
---
type: Decision
title: <the decision, as a statement>
status: proposed | accepted | superseded
---
# Context
<forces, measurements, the as-is diagram it refers to>
# Options
<2–3 options, each with what it costs and what it buys>
# Decision
<the option chosen and why>
# Consequences
<what gets easier, what gets harder, which rules and diagrams change>
```

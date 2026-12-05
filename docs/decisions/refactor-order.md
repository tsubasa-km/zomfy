---
type: Decision
title: "Refactor: what to restructure first"
description: "Proposed order: baseline tests, rules as warnings with two reference implementations, then desktop state, the desktop daemon API, the daemon root and agent ports, and last the protocol modules and renames."
status: stable
tags: [refactoring, plan]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

The as-is hotspots: `harness-agent.ts` (97 commits), `session-store.ts` (73), `daemon-connection.ts`
(52), `ThreadView.tsx` (47), `App.tsx` (45). The desktop state problems (P1–P3, P9) are felt by the
person (slow switching, stale or flickering status); the daemon problems (P5–P7) are felt by agents
making changes.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Desktop state first** (recommended): baseline → rules → split `session-store` and transcripts → daemon API/event bus → daemon root and ports → protocol → renames | Daemon stays tangled for longer | The person sees the benefit soonest (fewer re-renders, one writer per fact); the reference feature guides later work |
| B | Daemon first | Desktop pain stays longer | Agents' most-changed file is fixed first |
| C | Both in parallel | Two refactors at once collide in protocol and shared files | Faster in theory |

# Decision

Accepted 2026-12-03: A. Feature work stays limited to small fixes until the desktop state step is merged.

# Consequences

- Phase 4 writes one Mikado graph per step, starting with "threads store owns thread records".

---
okf_version: "0.3"
title: Zomfy
description: How Zomfy is meant to work and why — specs written before the code, the decisions behind them, and the research they came from. Read it before changing a feature.
license: MIT
---

# Specs

What a feature does, for whom, and how we know it works. Written or updated before the code; the code
follows the spec, and the spec's `status` says how far it has got.

* [Specs](specs/) - one concept per feature or part of one

# Decisions

* [Decisions](decisions/) - choices that shape several features, with the options weighed

# Research

* [Orca Bots, and a self-hosted equivalent for Zomfy](research/orca-bots.md) - what Orca Bots does, how its cloud connector works, and a Cloudflare design for Zomfy
* [A phone app for Zomfy](research/mobile-app.md) - Orca's and T3 Code's phone apps compared, their reception, and a plan for Zomfy's
* [Worktree skills and worktree storage](research/worktree-skills-and-storage.md) - how Orca ships and updates its worktree skills and keeps worktrees off the disk, and what Zomfy has of either
* [Refactoring Zomfy as a whole](research/refactoring-approach.md) - where the structure has drifted (measured), how engineers plan such a refactor, what agents do poorly at it, and the phased process Zomfy follows
* [Test suite audit: time, flakiness and overlap](research/test-suite-audit.md) - per-file test times, why tests timed out on busy machines (bun's preload timeout reaches one file only; wall-clock waits), the fast/full split, and deletion candidates
* [Claude's Projects as of December 2026](research/claude-projects.md) - what Anthropic's pages say about project knowledge, instructions, per-project memory and the coordinator that starts threads and reports back, as the model for the Master

# Refactor

* [Refactor](refactor/) - the whole-codebase refactor: as-is maps (measurements, C4, daemon components, event catalogue, glossary candidates), then the to-be design and plan

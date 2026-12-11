# As-is maps

Phase 1 of the refactor: the code as it is on 2026-12-03 (commit `0424327`), measured with the scripts in `scripts/arch/`.

# Whole system

* [Measurements of the daemon, protocol, relay and mobile app (as-is)](measurements.md) - Import-graph, cycle, hotspot and change-coupling numbers for packages/daemon, packages/protocol, apps/relay, packages/relay-contract and apps/mobile, with the cross-package coupling to the desktop app and what could not be measured.
* [C4 context and container diagrams of Zomfy (as-is)](c4-context-container.md) - Mermaid C4 Context and Container diagrams of the whole system as it is on 2026-12-03: the person, the desktop app, one daemon per host (local, WSL, SSH), the relay Worker and Durable Objects, the phone app, agent CLIs and SDKs, GitHub/GitLab, MCP servers and the bots' chat platforms.

# Daemon and protocol

* [Daemon components (as-is)](daemon-components.md) - The daemon's 187 non-test modules grouped into 17 components by what they do, with the measured dependencies between components, the cycles among them, and the modules everything reaches, such as harness-agent.ts with 80 internal imports.
* [Event catalogue of the daemon-desktop protocol (as-is)](event-catalogue.md) - Event Storming as a document for the daemon<->desktop link: every protocol method and notification, who sends it, which daemon handler or emitter produces it, which desktop modules consume it and which store state it changes, with duplicates, state with several writers and visible ordering assumptions.
* [Glossary candidates from the daemon and protocol (as-is)](glossary-candidates.md) - Terms used in packages/daemon and packages/protocol (session, chat, thread, workspace, worktree, project, host, agent, bot, workflow, run, turn, step, manager, helper and others), where each appears, and where one word means two things or two words mean one thing; input for the ubiquitous language the person decides in phase 2.

# Desktop

* [Desktop measurements](desktop-measurements.md) - import graph of apps/desktop (fan-in, fan-out, cycles with members, folder and area edges), hotspots and change coupling
* [Desktop components](desktop-components.md) - Mermaid component diagram of the desktop grouped by what the person does, with the dependencies between areas and into the shared modules
* [Desktop client state](desktop-state.md) - every store and module-level state: writers, readers, daemon events, kind, persistence; multiple writers, duplicated facts, store-to-store imports, derived state
* [daemon-connection and chat-actions](desktop-daemon-connection.md) - how the two modules sit between the protocol and the stores, their responsibilities and callers
* [Panes and windows](panes-and-windows.md) - how a split area finds its workspace from its front tab (resolvePaneContext and the sets), how layouts are stored, how windows are made, and the 48 files that read the pane's or the window's workspace (development 7228b398)

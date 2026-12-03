# Desktop

* [Desktop measurements](desktop-measurements.md) - import graph of apps/desktop (fan-in, fan-out, cycles with members, folder and area edges), hotspots and change coupling
* [Desktop components](desktop-components.md) - Mermaid component diagram of the desktop grouped by what the person does, with the dependencies between areas and into the shared modules
* [Desktop client state](desktop-state.md) - every store and module-level state: writers, readers, daemon events, kind, persistence; multiple writers, duplicated facts, store-to-store imports, derived state
* [daemon-connection and chat-actions](desktop-daemon-connection.md) - how the two modules sit between the protocol and the stores, their responsibilities and callers

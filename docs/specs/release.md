---
type: Spec
title: "Releasing Zomfy: the app, its daemons, the relay and the phone app together"
description: "Every release is one version of everything that speaks the protocol: the desktop app (which installs its own daemon build on each host), the self-deployed relay and the phone app are updated together, because no part keeps compatibility with another version; the steps after `bun run release`."
status: stable
x-zomfy-implementation: done
tags: [release, relay, mobile, daemon, protocol]
sources:
  - { id: decision, resource: "../decisions/refactor-protocol.md", title: "Decision: the protocol, amended 2026-12-06 (one step, no compatibility)" }
  - { id: relay, resource: "relay-settings.md", title: "Spec: Zomfy Relay settings and deploying it" }
  - { id: self-host, resource: "master/self-host.md", title: "Spec: running the relay on your own machine" }
  - { id: phone, resource: "mobile/app.md", title: "Spec: the phone app" }
---

# Problem

The desktop app, its daemons, the relay and the phone app all speak the Zomfy protocol. Since
2026-12-06 none of them handles a peer of another version ([decision](../decisions/refactor-protocol.md),
"Amended"): a protocol change lands in one step everywhere. A part left on an older version stops
working with the others.

# Behaviour

- **Desktop and daemons.** `bun run release` (in `apps/desktop`) publishes the app; installed copies
  update themselves, and the app installs its own daemon build on every host it connects to (this
  computer, WSL, SSH). Nothing more to do.
- **Relay.** After each release, the person's relay is updated to the same version:
  - on Cloudflare: `bun run deploy` in `apps/relay` ([relay settings](relay-settings.md));
  - run locally: restart `bun run relay:local` (or its service) on the released code
    ([self-host](master/self-host.md)).
- **Phone app.** After each release, the phone app is rebuilt and installed from the released code
  ([phone app](mobile/app.md), "Build").
- **Release notes** say, at the end of every release's notes: "Update the relay and the phone app to
  this version." The person adds it when publishing until `release.ts` writes it.

# Acceptance

- After a release, the desktop, a WSL host, the relay and the phone app all run the released version,
  and the phone reaches the desktop through the relay.

# Not covered

- An automatic relay deploy or phone build from `release.ts`.

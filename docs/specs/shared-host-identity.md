---
type: Spec
title: One host id for the desktop and the phone
description: Each daemon owns one stable host id (today's phone-gateway id, moved out of devices.json), reports it, and the data that leaves the desktop (the project catalog, the Inbox's links) is keyed by it, so the phone shows one card per project across hosts and opens Inbox links to chats on the desktop's WSL and SSH hosts; the desktop keeps its addresses only to reach a daemon. A plan in five changes, each shippable on its own.
status: stable
x-zomfy-implementation: in-progress
tags: [hosts, projects, mobile, desktop, daemon, protocol]
sources:
  - id: person
    resource: "the person's decision of 2026-12-15"
    title: "Plan a shared host identity: one host id both the desktop and the phone use, for one card per project across hosts and Inbox links to the desktop's other hosts."
  - id: decisions
    resource: "the person's answers of 2026-12-16"
    title: All seven open questions as recommended; build from change 1.
  - id: catch-up
    resource: /specs/mobile/catch-up-2026-12.md
    title: The phone app catches up with Zomfy (open questions 1 and 3, decision 10)
  - id: across-hosts
    resource: /specs/projects-across-hosts.md
    title: A project lives on hosts; each thread picks its host
  - id: code
    resource: https://github.com/tsubasa-km/zomfy/tree/development
    title: The code at v0.2.90 (ee1e19d7)
generated: { by: "claude-code/opus-5.5", at: "2026-12-15T09:00:00Z" }
---

# Problem

The desktop and the phone name the same daemon differently, so the phone cannot use what the
desktop records about hosts.[^catch-up]

- The phone shows the same project on two hosts as two cards (decision 10 of the catch-up). One
  card needs the desktop's project catalog, whose locations name hosts the desktop's way.
- An Inbox item linked to a chat on a WSL or SSH host opens nothing on the phone. Its link names
  the host the desktop's way too, and the phone cannot reach those daemons at all: the desktop
  pairs a phone with its own daemon only.

# Today's ids

Four ids name a host. None of them is shared by the desktop and the phone.[^code]

| Id | Made by | Value | Used for |
| --- | --- | --- | --- |
| **Desktop address** (`HostId`, `apps/desktop/src/daemon/hosts.ts`) | the desktop | `local`, `wsl:<distro>`, `ssh:<alias or user@host[:port]>` | How the desktop reaches a daemon (spawn in WSL, open an SSH tunnel), and the key of every desktop store and `localStorage` entry about a host. It is also what the desktop writes into the project catalog's locations, the Inbox's links and `start-tabs`' project refs, and what agents see from `list_hosts`. |
| **Self-reported id** (`HarnessState.host.id`, `hostInfo()` in `project-registry.ts`) | each daemon | `local`, or `wsl:<distro>` inside WSL. An SSH host's daemon also says `local`. | Only a label check in `session-store.ts` (`harness.host.id === id`). It cannot tell hosts apart. |
| **Gateway id** (`DeviceStore.hostId`, `~/.zomfy/devices.json`) | each daemon, on first start | a random UUID, stable for that daemon's home | The pairing offer and `GET /v1/hello`, the device challenge (`zomfy-device-v1\|hostId\|…`), push data and tags. On the phone it is `PairedHost.hostId` and the key of everything: connections, asks, the queue, turns, offline files. |
| **Relay id** (`~/.zomfy/relay.json`) | Zomfy Relay, at host registration | assigned by the Worker | The relay route (`relayHostId`) and the host link's auth. |

Where they meet:

- The **project catalog** is kept by the desktop's own daemon (`project-catalog.json`). Its
  locations are `{hostId: <desktop address>, projectId}`, and its entry ids start from one
  (`<address>:<projectId>`).
- The **Inbox** (`todos.json` on each daemon) links items by desktop address. The desktop writes
  its own, and the workflow engine writes `local` for its own daemon.
- `local` names a different machine on each desktop. A phone paired with two computers could not
  tell their catalogs' `local` apart even if it read them.

# The identity

**A host's id is its daemon's gateway id**, renamed the host id. It is the one id that already
exists for each daemon, is stable, and is unique per home. Paired phones and push tags already use
it, so they move by doing nothing.

- Each daemon keeps it in `~/.zomfy/host.json` (`{ "id": "<uuid>" }`). On its first start after the
  upgrade it adopts the `hostId` in `devices.json` when there is one, else makes a new UUID.
  `devices.json` stops holding it. This is a one-time move.
- The daemon reports it as `HarnessState.host.id`, in place of `local` or `wsl:<distro>`. The
  self-reported address goes away; `label` and `platform` stay.
- The phone gateway, push and pairing read it from there (the same value as today).
- The relay id stays as it is. It is the Worker's registration of the host key, used only by the
  relay route, and changing it would mean registering every host again.

**The desktop keeps its addresses only to reach a daemon** (decision 1).

- Its connection layer maps address ↔ id: it learns a daemon's id on connect from
  `HarnessState.host.id`. The host's saved snapshot (`lib/host-snapshots.ts`, which already keeps
  each address's last `HarnessState`) remembers the pair, so an offline host's id is known too,
  with no second copy of it in another store.
- **Anything that leaves the desktop is keyed by id:** the project catalog's locations, the
  Inbox's links, and what a phone reads.
- Desktop-only state (tab layouts, host snapshots, pins, the new-thread default) stays keyed by
  address. Only this desktop reads it, and an address is stable on one desktop.
- In code the two are separate types, `HostId` (the daemon's id) and `HostAddress` (how to reach
  it). `daemon/hosts.ts` owns the mapping, and stores import the one they key by.

# The host directory

The desktop's daemon learns which hosts the desktop knows, so the phone can name them.

- `_harness/hosts/report {id, address, label, platform}`: the desktop sends it for each host when
  it connects. The daemon keeps the list in `~/.zomfy/host-directory.json`, its own included. Each
  change is broadcast as `_harness/hosts/changed`.
- `_harness/hosts/list` returns `{id, label, platform, kind}` per host. `kind` is `local`, `wsl` or
  `ssh`, for the machine icon. The address is not returned: an SSH target is the person's
  infrastructure, and a phone has no use for it.
- **The one-time rekey.** The first report of an address rewrites, once, every catalog location
  and Inbox link that names that address to the reported id. The daemon rewrites its own `local`
  links itself, at load. A location of a host the desktop does not reach after the upgrade stays
  aside until that host is first reported (decision 3).

# What the phone reads, and under which scope

| Method or notification | Scope | Why |
| --- | --- | --- |
| `_harness/projectCatalog/list`, `_harness/projectCatalog/changed` | `chats:read` | Project names and which host projects are one project: the same as the project lists the phone already reads. |
| `_harness/hosts/list`, `_harness/hosts/changed` | `chats:read` | The names and kinds of the desktop's hosts, without addresses. |

Changing the catalog (`sync`, `place`, `detach`, `rename`) and reporting hosts stay on the desktop.

On the phone:

- **Project cards**: one card per catalog project. Its threads come from every paired host that
  holds one of its locations, matched by id. This replaces the catch-up's decision 10, one card per host project.
- **A location on a host the phone is not paired with** shows as that host's small mark on the
  card's header, drawn dashed (decision 5). It is not tappable.
- **Inbox links**: a link opens its chat on the paired host with that id. The `local` rule of
  change 12 goes.
- **Several catalog keepers** (the phone paired with two desktops): their catalogs are merged; a
  host project in both goes with the keeper paired first (decision 4).

# Reaching the desktop's other hosts

Opening a WSL or SSH chat from the phone needs the phone to talk to that daemon.

**Decided (decision 2): pair the phone with each host, as it is paired with the
desktop's own.**

- Settings › Devices gets the host picker.
- **Pair a phone** asks the picked host's daemon for the offer (`_harness/devices/offer` sent to
  that host, as the other device methods already can be).
- The device list and Revoke work per host.
- **Routes**: a WSL 2 daemon's LAN listener sits behind WSL's NAT, so WSL hosts pair over the relay
  (the host joins it with the existing host invite). An SSH host uses its tailnet or LAN listener
  when the phone can reach it, else the relay.
- The phone already merges hosts, so a newly paired WSL host's threads join their catalog
  project's card at once.

# Changes in order

Each change ships on its own, with its tests, and leaves nothing half-moved.

1. **The host id (daemon).**
   - `host.json`, adopting the gateway id or making one.
   - `HarnessState.host.id` reports it, and `DeviceStore`, the gateway and push read it.
   - `session-store.ts`' label check no longer compares the daemon's id with the address: an SSH
     host goes by its address, others by their daemon's label.
   - The desktop's address type is renamed `HostAddress` (a scripted rename, its own commit), and
     `HostId` names the daemon's id, from `packages/protocol`. Each host's id is read from its
     state, which its snapshot remembers.
   - **Two addresses that report one id** (a copied home) show an error on the second host's card
     in Settings › Hosts, and are not merged (decision 6). **New host id** there calls
     `_harness/host/renewId` on that host: its daemon makes a new id and forgets its paired phones,
     which could no longer connect.
   - *Shippable:* phones and data are unchanged; the desktop now knows every host's id.
2. **Catalog and Inbox by id (daemon and desktop).**
   - The host directory with `report` and `list`, and the one-time rekey.
   - `ProjectLocation.hostId` and `TodoLink.hostId` are documented as host ids.
   - Every writer uses ids: the desktop's catalog sync, place and detach, Add to Inbox, the setup
     dialog, and the workflow engine's Inbox item.
   - The desktop reads catalog locations through its id → address map.
   - *Shippable:* the desktop works as before on the new keys.
3. **The phone reads the catalog and the directory.**
   - The allowlist additions above, in their own commit.
   - Project cards across hosts, and the dashed mark for hosts the phone is not paired with.
   - Inbox links by id.
   - The catch-up spec's decision 10 and its open questions 1 and 3 close.
   - *Shippable:* one card per project for hosts the phone is paired with.
4. **Pair a phone with any connected host (desktop).**
   - The host picker in Settings › Devices, offers from the picked host, and devices and Revoke per
     host.
   - Relay setup for a WSL host when it has none.
   - *Shippable:* WSL and SSH chats open from the phone's cards and Inbox.
5. *(Decision 7.)* **One QR code for every connected host.** The desktop collects each host's
   offer into one pairing link, so the person scans once.

# Acceptance

- After the upgrade, a phone paired before it connects without pairing again, and its pushes
  still open the right chat.
- A project on this computer and in WSL is one card on the phone with both hosts' threads, once
  the phone is paired with both. Paired with this computer only, it is one card with this
  computer's threads and WSL's mark drawn dashed.
- An Inbox item linked to a WSL chat opens that chat on the phone when the phone is paired with
  the WSL host.
- After the upgrade, the desktop's catalog, its Inbox links and its project cards are unchanged.
  `project-catalog.json` and `todos.json` hold no address for any host that has connected since.
- A phone's `_harness/hosts/list` holds no address. A phone cannot call the catalog's write
  methods or `hosts/report`.
- `bun run typecheck`, `bun run arch:check` and the tests pass.

# Implementation status

- **Change 1, the host id: done** on `feat/host-id`.
  - **Protocol.** `HostId` names a daemon's own id; `HostInfo.id` is it; `_harness/host/renewId`
    gives a host a new one. The phone's allowlist does not list it, so phones cannot call it.
  - **Daemon.** `host-id.ts` keeps the id in `host.json` beside the registry's own state, so every
    test's temporary home has its own. It is read when the registry is made, so the id is there
    whenever the state is asked for. The protocol-stream baseline now shows the host's id as a
    UUID, not `local`; it was rewritten for that change alone. The first start adopts the gateway's id from
    `devices.json`, which no longer reads or writes it (an old file keeps the field until its next
    save). `hostInfo` moved there from `project-registry.ts`.
    - The gateway and push take the id from the registry.
    - `_harness/host/renewId` makes a new id, revokes every paired phone through the gateway (so
      the relay forgets them too), and broadcasts the host's new state.
  - **Desktop.**
    - A scripted rename makes the address type `HostAddress` in its own commit.
    - `isSshHost` moved to `daemon/hosts.ts` beside it.
    - A host's label is its daemon's own unless it is an SSH host. This replaces the old check of
      the daemon's id against the address.
    - `features/host-identity` holds the duplicate rule (only connected hosts count, so an old
      snapshot's `local` is never one), the card's error row and **New host id**.
  - **Preview.** `scripts/preview.ts --twin` starts a second daemon with a copy of the first's
    `host.json`, reached as the SSH host `preview-twin` (VERIFYING.md).
  - **Tests:** a new home, adopting the gateway's id, a copied home and its renew (`host-id.test.ts`);
    the renew handler forgetting the copy's phones and leaving the original's
    (`host-renew.test.ts`); and the duplicate rule (`tests/host-duplicates.test.ts`).
  - **Checked in a preview with `--twin`:**
    - The preview's existing home, paired with a phone during the catch-up, adopted that phone's
      gateway id as its host id.
    - Connecting `preview-twin` showed "Same host id as Windows" with **New host id** on its card
      ([hostid-conflict](shared-host-identity/hostid-conflict.png)).
    - **New host id** gave the twin a new id in its `host.json` and cleared the error
      ([hostid-renewed](shared-host-identity/hostid-renewed.png)). This computer's id did not
      change.
  - Not checked: a real WSL or SSH host, and a phone reconnecting after the move (its id did not
    change, and the gateway tests cover the challenge).
- **Change 2, catalog and Inbox by id: done** on `feat/host-directory`.
  - **Protocol.**
    - `host-directory.ts`: `_harness/hosts/report`, `hosts/list` and `hosts/changed`.
    - `ProjectLocation.hostId` and `TodoLink.hostId` are host ids. `isHostAddress` tells one still
      written by address.
  - **Daemon.**
    - `host-directory.ts` keeps `host-directory.json`.
    - A report rekeys, once, the catalog's locations (`rekeyHost`) and the Inbox's links
      (`rekeyTodos`) still under the reported address. Then every window hears the catalog, the
      list and the directory.
      - A location a sync by id added before the report gives way to the rekeyed one, which keeps
        the person's grouping.
      - A host whose id another address also reports is listed once and never rekeyed onto.
    - `hosts/list` gives no address. An SSH host's label is its address (`SSH: user@host:port`), so
      it is listed by its host alone, the machine's name a phone paired with it already gets.
    - `TodoStore` rewrites its own `local` links to this host's id the first time it reads the
      list. `services.addTodo` links to this host by id, so a failed workflow run's item no longer
      says `local`.
    - The catalog and To do stores are made once in `harness-agent.ts` and reach their handlers
      through the context, so the directory's handler can rekey both.
  - **Desktop.**
    - `daemon/host-ids.ts` maps address ↔ id from each host's state, beside `HostAddress`. The
      duplicate rule moved there from the feature, since the catalog store needs it too.
    - `project-catalog-store.ts` keeps the catalog as the daemon sends it (by id) and gives the rest
      of the desktop the catalog by address. That copy is worked out again only when the catalog or
      a host's id changes.
    - It writes `place`, `detach` and `sync` by id, and reports a host to the directory before
      syncing its projects.
    - A host flagged as a duplicate is never synced by id: its projects would overwrite the
      other's.
    - Add to Inbox, the Inbox's own add and the manager's `forward_to_person` write the host's id
      (`sharedHostId`).
  - **As built, not quite as decision 3 says.** A location of a host not reported since the upgrade
    is not kept aside. It stays in the catalog under its address, and the desktop reads it as that
    address, grouped as before, until the host's first report moves it to the id. Nothing is lost,
    and nothing keeps the old form once the host is seen.
  - **Rules.**
    - The report is sent from `project-catalog-store.ts`, which already calls the daemon for the
      catalog (it is among R6's existing files), so that the report always comes before the sync.
    - A first version through the feature's API made an import cycle, which `arch:check` refused.
  - **Tests:**
    - `rekeyHost` (`project-catalog.test.ts`);
    - the directory, the SSH label, the own-link rewrite, a report's rekey and what windows hear,
      and a copied home that is never rekeyed onto (`host-directory.test.ts`);
    - the desktop's map (`tests/host-map.test.ts`).
  - **Checked in a preview with `--twin`,** on a home with data from before the upgrade: a catalog
    by `local` and Inbox links with `local`.
    - On start, this computer was reported, and its catalog locations and both `local` links took
      its id. The sidebar's cards were unchanged
      ([directory-sidebar](shared-host-identity/directory-sidebar.png)).
    - The twin, sharing the id, was not reported, and its old `ssh:preview-twin` location stayed.
    - **New host id** on the twin reported it under its new id, and that location took it.
    - A to-do added in the Inbox linked to the open chat was saved with the host's id, and shows
      its link as before ([directory-inbox](shared-host-identity/directory-inbox.png)).
  - Not checked: a real WSL or SSH host, and Add to Inbox from a Next steps card on screen (the
    seeded chat showed only its first turn; the same `sharedHostId` path is covered by the Inbox's
    own add).

# Decisions

The person answered every open question on 2026-12-16, as recommended, and asked to build from
change 1.[^decisions]

1. **The desktop's own state stays keyed by address.** Only data that leaves the desktop (the
   catalog, the Inbox's links, what a phone reads) moves to host ids; the two types keep them apart
   in code. Keying every desktop store by id would need a migration that can run only once each
   host has connected.
2. **The phone pairs with each host** to reach the desktop's WSL and SSH hosts. The desktop's daemon
   does not forward a phone's calls to other daemons.
3. **Locations and links of a host not seen after the upgrade** are kept aside in their file and
   rekeyed when that host is first reported. Until then the desktop shows that host's project from
   its snapshot as its own card.
4. **One phone, two desktops:** their catalogs are merged; a host project in both goes with the
   keeper paired first.
5. **A location on a host the phone is not paired with** shows as that host's mark, dashed, on the
   card's header, not tappable.
6. **Two hosts with one id** (a copied home): the desktop shows the second as an error in Settings ›
   Hosts, with **New host id**, which makes that daemon a new id; its phones pair again.
7. **One QR code for every host** (change 5): yes, after change 4 has been used with one QR per
   host.

# Open questions

None open.

[^decisions]: The person's answers of 2026-12-16
[^catch-up]: docs/specs/mobile/catch-up-2026-12.md, decision 10, change 12 and open questions 1 and 3
[^code]: apps/desktop/src/daemon/hosts.ts, packages/daemon/src/project-registry.ts (hostInfo), packages/daemon/src/device-store.ts, packages/daemon/src/relay-pairing.ts, packages/protocol/src/project-catalog.ts, packages/protocol/src/todos.ts, packages/daemon/src/workflow-engine.ts, apps/desktop/src/stores/devices-store.ts

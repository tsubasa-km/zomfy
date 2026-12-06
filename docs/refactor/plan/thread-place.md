---
type: Research
title: "Plan: a thread states its project, host and folder; Workspace is renamed"
description: "Data side of the projects-open-as-panes decision (points 1 and 7): how a thread reaches its host, folder and project today with every reader measured, the design for a thread record that states them (protocol expand/contract, project ids across hosts, No project, migration of the stored records), the sizing and order of the Workspace rename, and the rules for the new boundary (TP1-TP3). Agreed by the person 2026-12-05."
status: stable
tags: [refactoring, threads, projects, hosts, protocol, vocabulary, plan]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
sources:
  - { id: decision, resource: "../../decisions/projects-open-as-panes.md", title: "Decision: projects open as panes (points 1 and 7)" }
  - { id: vocabulary, resource: "../../decisions/refactor-vocabulary.md", title: "Decision: vocabulary, as amended 2026-12-05" }
  - { id: protocol, resource: "../../decisions/refactor-protocol.md", title: "Decision: protocol per context, expand/contract" }
  - { id: across-hosts, resource: "../../specs/projects-across-hosts.md", title: "Spec: projects across hosts" }
  - { id: threads-plan, resource: "threads-store.md", title: "Plan: features/threads owns thread records" }
  - { id: rules, resource: "../rules.md", title: "Refactor rules in CI" }
---

# Goal

From the [decision](../../decisions/projects-open-as-panes.md), points 1 and 7:

- **G1.** A thread record states its project (or No project), its host and its folder. The window
  stops working the project out from the folder; only the threads feature reads a thread's place.
- **G2.** The code's `Workspace` (a place on disk: main checkout, worktree, scratch or plain folder)
  is renamed, by codemod, with expand/contract on the wire. This is a later, separate goal.

Out of scope: moving a thread to another host; the pane side (the project panes plan,
`project-panes.md`, and the pane and window specs).

**Agreed by the person on 2026-12-05**, every choice as recommended below (recorded in the
[decision's follow-up](../../decisions/projects-open-as-panes.md), "Follow-up decisions (2026-12-05)").
The first leaf is E1.

**Progress.** E1, E2 and E3 are done (merged into `refactor/integration` by 2026-12-06): the daemon
states every thread's project and migrated the saved records; `projectOfThread` and `placeOfThread`
are the only way to a thread's project and place; TP1 and TP2 are at 0 and run at severity `error`.
Next: W0 (the rename table, with TP3), then C1 after the next release, then W1–W6.

# As-is (measured at 7228b398, 2026-12-05)

## How a thread reaches its place

```mermaid
flowchart LR
  subgraph Host["Host daemon (one per host)"]
    SR["SessionRecord<br/>workspaceId, cwd<br/>(no host, no project)"]
    WS["Workspace<br/>id, projectId, path"]
    HP["Project (host project)<br/>id, path"]
    SR -- workspaceId --> WS -- projectId --> HP
  end
  subgraph Win["Window"]
    TR["ThreadRecord<br/>+ hostId from the connection"]
    POS["projectOfSession()<br/>folder → host project"]
    CAT["project catalog (this computer's daemon only)<br/>catalogEntryOf(hostId, projectId)"]
    TR --> POS --> CAT
  end
  SR -- "sessions list over one host's connection" --> TR
```

- **Protocol.** `SessionInfo` (`packages/protocol/src/sessions.ts:39`) has `workspaceId: string | null`
  (null for a session an outside ACP client opened by cwd alone) and `cwd`. It has no host and no
  project. `sessionCreate` takes a `workspaceId`; `sessionMove` takes a `workspaceId` or a `folder`.
- **Host.** Not on the record. The window adds `hostId` when it takes a host's list in
  (`features/threads/model/threads-store.ts:40`, `recordOf`): the key of the connection the list came
  on. A daemon names itself in `HarnessState.host.id` (`'local'`, `'wsl:<distro>'`; daemon
  `hostInfo()`), but that name is the daemon's own: another computer, or an SSH connection, keys the
  same host differently, which is why `session-store.ts:183` falls back to `hostLabel(id)` when the two
  differ.
- **Folder.** `workspaceId` → the host's `Workspace` record; `cwd` is a copy of its path. On this
  computer `cwd` equals the folder's path in all 290 records.
- **Project.** Never stored. The window looks it up: `projectOfSession` (`lib/session-project.ts`)
  finds the folder, then the host project with the folder's `projectId`; many readers do the same
  inline. A project across hosts is then the catalog entry holding that host project
  (`catalogEntryOf` in `stores/project-catalog-store.ts`).
- **Threads without a folder** (`workspaceId: null`, outside ACP clients) are dropped by the window at
  `applyThreadList`.

## Project catalog ids and host project ids

[Spec](../../specs/projects-across-hosts.md). A host project id is the host's own (a random id in the
host's `state.json`). The catalog lives only in this computer's daemon (`project-catalog.json`): a
`CatalogProject` has an `id` and `locations: { hostId, projectId }[]`, the first its main location.
Its id is `<hostId>:<projectId>` of the location it started from, or random; a host project no entry
holds stands for an entry of its own with that id (`catalogEntryOf`). `Place` and `Detach` move a
location between entries, so which entry a host project belongs to changes over time, and a host's
daemon, which other computers connect to as well, never sees the catalog.

On this computer: 18 catalog entries, each with one location (11 on `wsl:Ubuntu-26.04`, 7 on
`local`), every id equal to its main location's key; 7 host projects and 21 folders on `local`.

## Stored thread records on this computer

`~/.zomfy/sessions/index.json` on `local` (the WSL host's records were not measured):

| Folder of the record | Records | Project found today |
|---|---|---|
| A folder of a host project | 285 | yes, through the folder |
| The floating folder (`workspaceId: 'floating'`, a virtual record, not in `state.json`) | 4 | no: No project |
| A scratch folder | 1 | no: No project |
| **All** | **290** | |

The four floating threads have `cwd` = the home folder, which is also the path of a host project
named after it: **matching a project by path would put them in the wrong project**. Removing a
folder closes its threads (`workspaceRemove` → `sessions.removeWorkspace`), so no record points at a
folder that is gone.

## Readers of a thread's place

Counted with a type-aware scan (ts-morph): property reads and destructuring of `hostId`,
`workspaceId`, `cwd` and `projectId` on a value typed `ThreadRecord` / `SessionInfo` (desktop) or
`SessionRecord` / `SessionInfo` (daemon), tests and scenarios left out.

**Desktop: 221 reads in 48 files** (`workspaceId` 122, `hostId` 90, `cwd` 9). Inside
`features/threads/`: 4 files (14 reads); `daemon/events.typecheck.ts`: 1; **outside: 43 files, 206
reads.** The largest:

| File | workspaceId | hostId | cwd |
|---|---|---|---|
| `components/native-chat/NativeChatComposer.tsx` | 9 | 14 | 1 |
| `manager/manager-tool-runner.ts` | 5 | 14 | |
| `components/ThreadView.tsx` | 7 | 4 | 7 |
| `components/sidebar/ChatList.tsx` | 8 | 8 | |
| `chat-actions.ts` | 4 | 10 | |
| `app/thread-reactions.ts` | 12 | | |
| `side-chat-actions.ts` | 9 | 2 | |
| `app/thread-navigation.ts` | 7 | | |
| `components/sidebar/SessionRow.tsx` | 6 | | |
| 34 other files | 1–5 each | | |

Project lookups: `projectOfSession` 4 calls in 3 files (`NativeChatComposer`, `ThreadView`,
`manager-tool-runner` ×2), each feeding `mainLocationOf`; catalog lookups `catalogEntryOf` ×10, `locationKey` ×12,
`mainLocationOf` ×5 in 9 files.

**Daemon: 84 reads in 15 files** (`workspaceId` 54, `cwd` 30): `harness-agent.ts` 23,
`handlers/session-handlers.ts` 19, `split-coordinator.ts` 11, `session-move.ts` 6,
`automation-service.ts` 4, ten others 1–3.

# Design (agreed)

## D1. What the thread record states

| | Project stated as | Costs | Buys |
|---|---|---|---|
| **A** | **The host project id on the wire (`projectId: string \| null`); the window's record adds the host from the connection; the project across hosts stays a selector over the catalog** (**chosen**) | One field; the catalog lookup stays (it is what a project across hosts *is*) | The host's daemon can state it (it knows its projects); no copy of catalog state to keep in step; every computer reading the host agrees |
| B | The catalog project id on the record | The daemon cannot know it (the catalog is on one computer); records must be rewritten on every `Place` / `Detach` | Nothing over A: the catalog id is one lookup from A |
| C | Both | B's costs | — |

So, with A:

- **Wire** (`SessionInfo`): `projectId: string | null` added; `workspaceId` and `cwd` stay as the
  folder (renamed in G2). No host field: the daemon's own name for itself is not the window's key for
  it (see As-is), so a host field would be a second, sometimes wrong, name.
- **Window** (`ThreadRecord`): `hostId` (from the connection, as today), `projectId`, the folder. The
  project the sidebar and panes group by is `catalogEntryOf({ hostId, projectId })`, a selector in the
  threads feature (`projectOfThread`), never a stored copy.
- **Where the project id comes from for a project set up on several hosts:** each host states its own
  host project; the catalog on this computer joins them. A thread on host H belongs to the catalog
  project whose location on H is the thread's `projectId`, as the spec already says. Nothing new is
  stored per computer.

## D2. No project

`projectId: null`: the floating folder and scratch folders, as today. Threads of outside ACP clients
(`workspaceId: null`) stay out of the window (today's behaviour); listing them under No project is a
separate change if wanted.

## D3. Who writes `projectId`

The daemon, and only where the folder is set: `sessionCreate`, fork, side chats, resume of an imported
thread, `sessionMove` (a thread moved to a folder of another project changes project with it) and a
folder that follows its project to another path (`session-move.ts` `follow`). It is the folder's
`projectId` at that moment. The window never writes it.

## D4. Protocol steps (expand/contract, [decision](../../decisions/refactor-protocol.md))

The protocol has no version handshake; compatibility is by optional fields ("older daemons ignore
it", 28 places in `sessions.ts`).

| Step | Change | Old windows / old daemons |
|---|---|---|
| **E1** expand | `SessionInfo.projectId?: string \| null`; the daemon writes it (D3) and migrates its records (D5) | ignore it |
| **E2** | The threads feature reads `projectId` when present, else the folder lookup, in one place (`projectOfThread`); a consumer contract test pins both paths | a window on an old daemon keeps working |
| **E3** | Every reader outside the threads feature goes through its API (D6); `projectOfSession` is deleted | — |
| **C1** contract | `projectId` required (`string \| null`); the fallback in `projectOfThread` is removed | after a release in which every host the app installs (local, WSL) runs E1; an older daemon is asked to update |

## D5. Migrating the stored records

In the daemon, when the session registry loads `index.json`: a record without `projectId` gets the
`projectId` of its folder; the floating folder, a scratch folder and a missing folder give `null`.
Never by path: the home-folder project would claim the floating threads. The registry writes the
index once after migrating, keeping a copy (`index.json.before-project-id`) as earlier migrations did.
On this computer: 285 records gain their project, 5 get `null`. Idempotent; the `workspaceId` key
stays until G2.

## D6. What the window stops inferring, and the threads feature's read API

| Today | After |
|---|---|
| project from the folder (`projectOfSession`, inline `allWorkspaces().find(...)` → `projectId`) | `projectOfThread(thread)`: the record's `projectId` through the catalog |
| a component reading `thread.hostId` to send a request for the thread | the feature's `api/` takes the thread id and finds the host |
| `thread.workspaceId` / `thread.cwd` read by components to find the folder, its path or its tabs | `threadFolder(thread)` / `threadPlace(thread)` selectors in the threads feature |

The 43 files outside the feature move file by file, smallest first, each a leaf on its own branch,
grouped as in the [threads plan](threads-store.md): sidebar (ChatList, SessionRow, counts), chat view
(ThreadView, composer, empty state, attach menu, mentions), actions (`chat-actions`,
`side-chat-actions`, `chat-rename-archive`), app coordinators, manager, the rest.

The daemon side (84 reads) moves with the `contexts/threads` work of the
[daemon structure decision](../../decisions/refactor-daemon-structure.md); no rule is proposed for it
until that context exists.

# G2: renaming Workspace (a later step)

## Three meanings of "workspace" in the code

1. **The folder record** (`Workspace`, `workspaceId`, `allWorkspaces`, `_harness/workspaces/*`): the
   subject of G2.
2. **A split area** (`WorkspaceTab`, `WorkspaceLayout`, `activeWorkspaceId` in layouts,
   `WorkspaceBoard`): becomes **pane**, planned with the project panes.
3. **LSP / editor terms** (`workspaceEdit`, `workspaceFolders`, `LspWorkspaceEdit`): the LSP's own
   words. Kept.

A codemod cannot tell them apart by name, so G2 starts with a rename table classifying every name.

## Size

| Where | Occurrences | Distinct names | Files mentioning | Files named `*workspace*` |
|---|---|---|---|---|
| `packages/protocol/src` | 271 | 34 | 26 | 1 |
| `packages/daemon/src` | 2,405 | 75 | 113 | 15 |
| `apps/desktop/src` | 4,690 | 188 | 292 | 33 |
| `apps/relay/src`, `packages/relay-contract/src` | 3 | 2 | 3 | 0 |

Most used (desktop): `workspaceId` 1,858, `workspace` 1,196, `allWorkspaces` 179, `workspaces` 162,
`Workspace` 111, `activeWorkspaceId` 85, `WorkspaceTab` 56, `selectWorkspace` 46.

**On the wire:** 12 methods `_harness/workspaces/{create, createScratch, remove, update, reorder,
summaries, inspect, sizes, freeSpace, cleanupList, cleanupLastRun, leftoverRemove}`; fields
`workspaceId` (55 required, 9 optional), `workspaces`, `workspace`, `workspaceIds`,
`parentWorkspaceId`, `homeWorkspaceId`, `floatingWorkspaceId`; `HarnessState.workspaces`. **Agent
tools:** `create_workspace`, `list_workspaces` (named in agents' prompts and the `zomfy-worktrees`
skill). **Stored:** `state.json` `workspaces`, `sessions/index.json` `workspaceId`, layout snapshots and
`localStorage` keys in the window. **Translations:** 148 lines in `apps/desktop/src/i18n/ja/` (shell 81,
pages 43, chat 15, 9 elsewhere) and 101 distinct English keys with "Workspace"; most are meaning 2 and
are reworded with the panes work.

## Codemod and order

The codemod renames **symbols, not text**: ts-morph's language-service rename of each declaration in
the table (`scripts/codemods/workspace-rename-table.json`: old name, new name, meaning), so every
reference follows and unrelated names that merely contain "workspace" stay. Files named `*workspace*`
are moved by the same script with their imports (`move-named-imports.ts` pattern).

| Step | Change |
|---|---|
| **W0** | The rename table, every name classified (1, 2 or 3) and its new name; the person reviews it |
| **W1** expand (wire) | The daemon answers the new method names as well as the old; it accepts and sends the new field names beside the old (`folderId` beside `workspaceId`, `_harness/folders/*` beside `_harness/workspaces/*`); agent tools get new names with the old kept as aliases |
| **W2** | Clients switch to the new names: desktop, relay contract, phone |
| **W3** | Identifiers by codemod, one package per branch: protocol types (old names kept as deprecated aliases for one step), then daemon, then desktop, in feature-sized batches |
| **W4** | Translations and UI strings reworded (meaning 1 here; meaning 2 with the panes work) |
| **W5** | Stored keys: `state.json` and `index.json` migrated by the daemon on load, with a copy kept; window `localStorage` keys through the persistence module's migration |
| **W6** contract | Old wire names, aliases and deprecated types removed, under the same condition as C1 |

G1 goes first: it adds one field and moves readers behind the threads feature, which shrinks the
desktop part of G2 (the readers it moved are renamed in one place).

# Rules

Accepted with these baselines; in [rules.md](../rules.md), section "TP1–TP3: thread place". TP1 and
TP2 run in `arch:check`; TP3 lands with W0. Short form:

| # | Rule | Baseline |
|---|---|---|
| TP1 | Only `features/threads/` reads `hostId`, `workspaceId`, `cwd` or `projectId` off a thread record (type-aware) | 43 files |
| TP2 | A thread's project, host project or catalog project, comes only from the threads feature (`projectOfThread`): no `projectOfSession` outside it | 3 files (4 calls: the composer, `ThreadView` and the manager ×2) |
| TP3 | The retired `Workspace` names (G2 table) do not grow | counted at W0 |

# Decisions (agreed 2026-12-05)

1. **D1:** the record states the host project id (A), not a catalog id.
2. **D1:** no host field on the wire; the window's record keeps the host from the connection.
3. **D2:** threads of outside ACP clients stay out of the window.
4. **D4 / C1:** when the fallback goes, an older daemon is asked to update.
5. **G2:** the folder record is renamed **`Folder`** (git worktrees, the main checkout, scratch and
   plain folders).
6. **G2:** the wire is renamed too (W1/W6), old and new names accepted during the change, agent tool
   names such as `create_workspace` included.
7. Rules TP1–TP3 accepted with the baselines above.

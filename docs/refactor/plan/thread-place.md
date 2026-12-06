---
type: Research
title: "Plan: a thread states its project, host and folder; Workspace is renamed"
description: "Data side of the projects-open-as-panes decision (points 1 and 7): how a thread reaches its host, folder and project today with every reader measured, the design for a thread record that states them (protocol changes, project ids across hosts, No project, migration of the stored records), the sizing and one-shot steps of the Workspace rename (no backward compatibility, 2026-12-06), and the rules for the new boundary (TP1-TP3). Agreed by the person 2026-12-05."
status: stable
x-zomfy-implementation: done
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
  is renamed `Folder`, by codemod, in one-shot steps: no old names kept beside the new ones.

Out of scope: moving a thread to another host; the pane side (the project panes plan,
`project-panes.md`, and the pane and window specs).

**Agreed by the person on 2026-12-05**, every choice as recommended below (recorded in the
[decision's follow-up](../../decisions/projects-open-as-panes.md), "Follow-up decisions (2026-12-05)").
The first leaf is E1.

**Done (2026-12-07).** Every step is merged into `refactor/integration` (74d3da71, and the last leaf
that stops reading the old `ACP_HARNESS_*` variables and `acp-harness.yaml`): a thread states its
project, host and folder, and only the threads feature reads them (TP1, TP2 at 0, `error`); the folder
record is Folder on the wire, in the daemon and in the window (R1a–R1d, R2, R3, with the pane lane's
V1 and R4), with every stored file migrated once and no old name read anywhere; TP3 is at 0 and runs
at `error`. What follows is the plan as it was carried out.

**Progress.** E1, E2 and E3 are done (merged into `refactor/integration` by 2026-12-06): the daemon
states every thread's project and migrated the saved records; `projectOfThread` and `placeOfThread`
are the only way to a thread's project and place; TP1 and TP2 are at 0 and run at severity `error`.
W0 (the rename table) is reviewed; C1 and TP3 are done. R1 runs per context (R1a folder record, R1b threads, R1c workflows, R1d the rest; decided 2026-12-06), each one step across protocol, daemon, desktop, relay and phone app with its stored data migrated once. R1a, R1b and R1c are merged. R1d renames the rest of the protocol's meaning-1 names (each context's `workspaceId` field and parameter, `homeWorkspaceId`, the phone scope `workspaces:operate` → `folders:operate`, the phone's host tree), the agent tools `list_projects` and `create_worktree` with their `folderId` argument and prompt texts, the `zomfy-worktrees` skill and `ZOMFY_FOLDER_NAME`; `bots.json`, `automations/automations.json`, `todos.json`, `devices.json` and `inline-terminals/*.json` are migrated once. Left for later: the LSP capability key `workspace` in `packages/protocol/src/lsp.ts` (the LSP word, meaning 3, which TP3 counts because the table's `workspace` row says "all"), and the window's own names (R3). R2 renames the daemon's own names with `scripts/codemods/rename-daemon-names.ts` (locals, functions and types first, members after, a declaration whose new name is already used around it left for a hand rename): `WorkspaceManager` is `ProjectRegistry` in `project-registry.ts`, the `workspace-*.ts` files are `folder-*.ts`, and `splits.json` is migrated once. R3 renames the window's own names with the same codemod (`scripts/codemods/rename-own-names.ts desktop`), leaving the pane lane's layout-key spots (`DraggedTab.workspaceId` and its drop target in `tab-drag.ts`, `activeTabContext` in `pane-split-commands.ts`, the parameter of `layoutKeyOf`) and the `data-workspace-*` attributes to it; the `components/sidebar/Workspace*` and other `workspace-*` files are `Folder*` / `folder-*`; the Tauri command `open_workspace_in` is `open_folder_in`; the window's stored editor tabs, panel and browser tabs, review notes and start tabs are migrated once at start (`shared/persistence/folder-rename.ts`). TP3 is at 7: those spots and six stale translation keys, both the pane lane's.

**No backward compatibility (the person, 2026-12-06).** The desktop installs its own daemon build on
every host it connects to (local, WSL, SSH), so the window and its daemons always run the same build:
no step keeps an old name as an alias, no wire accepts old and new names for a while, and nothing
falls back for an older peer. The relay (`apps/relay`, its contract) and the phone app (`apps/mobile`)
speak the protocol too: they are changed in the same step as the protocol, and **every release updates
the relay and the phone app together with the app** ([releasing](../../specs/release.md)). Stored
data is not compatibility: a renamed stored key is migrated once at load (a copy kept), never read
under both names.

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

## D4. Protocol steps

| Step | Change |
|---|---|
| **E1** (done) | `SessionInfo.projectId?: string \| null`; the daemon writes it (D3) and migrates its records (D5) |
| **E2** (done) | The threads feature reads `projectId` in one place (`projectOfThread`) |
| **E3** (done) | Every reader outside the threads feature goes through its API (D6); `projectOfSession` is deleted |
| **C1** (now) | `projectId` required (`string \| null`); the folder fallback in `projectOfThread` is removed. Not after a release: window and daemons run the same build (see "No backward compatibility" above) |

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

The codemod renames **declarations, not text**: ts-morph's language-service rename of each meaning-1
row of the table (`scripts/codemods/workspace-rename-table.json`, [W0](workspace-rename.md)), so every
reference follows across packages and unrelated names that merely contain "workspace" stay. Files are
moved with `git mv` (the ratchet follows renames). Each step is one branch and leaves everything green;
none keeps an old name.

| Step | Change, in one branch |
|---|---|
| **W0** (done) | The rename table, every name classified and named; reviewed by the pane lane and the person |
| **R1** wire | The protocol's meaning-1 names (`Workspace` → `Folder`, `workspaceId` → `folderId`, `_harness/workspaces/*` → `_harness/folders/*`, `WORKSPACE_METHODS` → `FOLDER_METHODS`, …) renamed **together with every user of them**: daemon, desktop, relay contract, phone app. The agent tools (`list_workspaces` → `list_projects`, `create_workspace` → `create_worktree`) and their prompt texts, the `zomfy-worktrees` skill, and the setup-script variable `ZOMFY_WORKSPACE_NAME` → `ZOMFY_FOLDER_NAME`. The daemon's stored `state.json` (`workspaces`, `parentWorkspaceId`, …) and `sessions/index.json` (`workspaceId`) are migrated once at load, a copy kept; the window's cached host snapshots are dropped by a new key, since a host's state is fetched again on connect |
| **R2** daemon | The daemon's own meaning-1 names: `WorkspaceManager` → `ProjectRegistry`, `workspace-*.ts` → `folder-*.ts`, locals and helpers |
| **R3** desktop | The window's meaning-1 names, in batches by area (features, app and lib, then components, then stores), and the Tauri command `open_workspace_in` → `open_folder_in` by hand in Rust; window `localStorage` keys that change are migrated once through the persistence module |
| **R4** strings | Translations and UI strings that say workspace and mean a folder (meaning 2 strings go with V1) |
| **V1** (pane lane) | The meaning-2 rows, on top of R3 |

TP3 counts the meaning-1 names left; each step lowers it, and it turns to error at 0.

# Rules

Accepted with these baselines; in [rules.md](../rules.md), section "TP1–TP3: thread place". TP1 and
TP2 run in `arch:check`; TP3 lands with W0. Short form:

| # | Rule | Baseline |
|---|---|---|
| TP1 | Only `features/threads/` reads `hostId`, `workspaceId`, `cwd` or `projectId` off a thread record (type-aware) | 43 files |
| TP2 | A thread's project, host project or catalog project, comes only from the threads feature (`projectOfThread`): no `projectOfSession` outside it | 3 files (4 calls: the composer, `ThreadView` and the manager ×2) |
| TP3 | The retired `Workspace` names (G2 table) do not grow | counted the day it lands, after C1 |

# Decisions (agreed 2026-12-05)

1. **D1:** the record states the host project id (A), not a catalog id.
2. **D1:** no host field on the wire; the window's record keeps the host from the connection.
3. **D2:** threads of outside ACP clients stay out of the window.
4. **D4 / C1:** ~~when the fallback goes, an older daemon is asked to update~~ superseded on
   2026-12-06: no fallback at all, C1 now (window and daemons run the same build).
5. **G2:** the folder record is renamed **`Folder`** (git worktrees, the main checkout, scratch and
   plain folders).
6. **G2:** the wire is renamed too, agent tool names included; ~~old and new names accepted during the
   change~~ superseded on 2026-12-06: one-shot, no aliases (R1).
8. **G2 names (2026-12-06):** `WorkspaceManager` → `ProjectRegistry`; `list_workspaces` →
   `list_projects`; `create_workspace` → `create_worktree`; `open_workspace_in` → `open_folder_in`;
   `ZOMFY_WORKSPACE_NAME` → `ZOMFY_FOLDER_NAME`, the old one not kept.
7. Rules TP1–TP3 accepted with the baselines above.

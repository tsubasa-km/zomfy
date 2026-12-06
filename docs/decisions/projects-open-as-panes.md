---
type: Decision
title: "Projects open as panes: a project has its threads, a pane opens a project, and the word workspace goes away"
description: "A thread belongs to a project (or No project) and keeps its host and folder; a split area of a window is a project pane whose header row, +, commands, pins, shortcuts and right sidebar act on its project while its tabs may come from any project; every window has the same panes; 'workspace' is retired from the UI and the code."
status: stable
tags: [architecture, panes, threads, projects, hosts, windows, vocabulary]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
---

# Context

Today a split area of the window (called a workspace in the UI) has no identity of its own. Its
context is worked out from the tab in front, and a tab belongs to the **folder** (code: `Workspace`,
a main checkout, worktree or scratch folder) it was opened in
([workspaces spec](../specs/panes-as-workspaces.md)). So:

1. Opening a terminal of another host from a split area's `+` opens it in a folder of that host, the
   tab comes to the front, and the whole area switches to that folder's tabs.
2. A pop-out window is fixed to one folder, cannot be split, and draws the standard Windows title bar.
3. A thread keeps its folder (`workspaceId`, `cwd`) but not its host (the daemon that stores it is its
   host), and it reaches its project only through its folder.
4. "Workspace" means a split area to the person and the UI, and a folder in the code.

Two other shapes were considered. *A workspace tied to a project* had to decide what happens to tabs
of other projects and brought the switching back. *A workspace with only tabs, saved and restored by
name* worked but lost what the person wants most: one place per project where its tools are.

The person's proposal: **a project has its threads**, and a split area **opens a project**. Tabs of
other projects may sit in it, but the `+`, the commands, the pins, the shortcuts and the right
sidebar are the project's. A header row above the tabs shows the project and holds those buttons.
"Workspace" is retired.

```mermaid
flowchart LR
  subgraph Proposed
    Win[Any window] --> Pane[Project pane]
    Pane --> Pr[Project]
    Pane --> Tabs[Tabs: from any project]
    Pr --> Th[Threads]
    Tabs -.-> Th
    Th --> H[Host] & F[Folder] & S[Agent settings]
    Pr --> Loc[Its folder on each host]
    F -.-> Loc
  end
```

# Decision

Accepted 2026-12-05 by the person, with every recommendation below; recorded by the agent.

## 1. A project has its threads

A thread belongs to one project, or to **No project** (quick threads), and keeps its **host**, its
**folder** (the project's checkout or worktree on that host, or a scratch folder) and its agent
settings as its own. The thread record states its project, host and folder; the window stops working
them out from where the record came from or from the folder. Moving a thread to another folder of
the same host stays possible; moving it to another host is not part of this decision.

## 2. A split area is a project pane

- A pane opens one project, or No project. The project is the pane's own state, saved with the
  window's layout; it never changes because of the tab in front.
- **Header row** (new, above the tab strip): the project's mark and name (a menu to open another
  project in this pane), then the project's pinned buttons, its commands (`コマンド`) and shortcuts,
  and at the right end the right sidebar's buttons, moved up from the tab strip. The tab strip below
  holds only the tabs and the `+`.
- The `+`, the commands, the pins, the shortcuts and the right sidebar act on the **pane's project**:
  a new thread starts in it, a shell opens in its folder on the chosen host (the hosts it is set up
  on first, the last used preselected; another host offers to set it up there), the sidebar shows its
  files, changes and panels.

## 3. Tabs of other projects

A pane may hold tabs of other projects (opened by dragging, or from the sidebar, see 4). Such a tab
shows its project's mark so it is told apart; it changes nothing about the pane: the header, `+` and
sidebar stay the pane's project.

## 4. Opening a thread from the sidebar

- If its tab is open in the window, that tab comes to the front.
- Otherwise: if a pane of its project is open, it opens there; else **the focused pane
  opens that project** (its header changes to it) and the thread opens in it, while the tabs it had
  stay as tabs of another project, so nothing is hidden.
- Alternatives: open it as another project's tab in the focused pane without changing the pane; or
  always open a new pane beside it for that project.

## 5. A project pane remembers its tabs

Each project keeps its last pane's tabs (order, the one in front), so opening the project again, in
any window, brings them back. This replaces the "save and restore a workspace" idea; the same
project may be open in two panes, each with its own tabs.

## 6. Every window is the same

A pop-out window has the same project panes as the main window: it can be split, each pane has its
header row, its layout is saved with the window, tabs move between windows, and it draws Zomfy's own
title bar.

## 7. The word "workspace" goes away

This amends [refactor-vocabulary](refactor-vocabulary.md): the person and the UI say **project** (a
project pane, or just "the project"); the code calls a split area a **pane**; a place on disk is a
**worktree** (git) or **folder** (non-git). `Workspace` in the code, protocol and stores is renamed by
codemod and expand/contract in the protocol; UI strings and translations that say workspace are
reworded.

# Consequences

- The two reported problems go away at their cause: a terminal of another host is one more tab of
  the pane (points 2 and 3), and a pop-out window can be split and gets the right title bar (point 6).
- `resolvePaneContext` and the "set" rules of the workspaces spec are replaced by a stored project per
  pane; the workspaces, pane sidebars, new tab menu and pop-out window specs are rewritten; existing
  layouts are migrated (a pane takes the project of the tab it showed in front).
- The thread records gain an explicit project and host (protocol expand/contract).
- Follows the `structured-refactor` skill: this decision, then the specs, then rules for the new
  boundaries (a pane's tools read its project, never the front tab's folder; only the threads feature
  reads a thread's host and folder), then small steps.

# Not decided here

Moving threads between hosts; how projects are set up across hosts (unchanged, see
[projects-across-hosts](../specs/projects-across-hosts.md)).

# Follow-up decisions (2026-12-05)

Accepted by the person on 2026-12-05 for the [project panes plan](../refactor/plan/project-panes.md)
and the [thread place plan](../refactor/plan/thread-place.md); recorded by the agent.

- **What a pane's tools act on**: the `+`, `コマンド` and the right sidebar act on the folder of the
  thread in front when that tab is a thread of the pane's project (its worktree, on its host); with
  any other tab in front they keep the folder they had, and a new pane starts at the project's main
  checkout on the last used host. This changes only what the tools act on: the pane's project and
  its tabs never follow the tab in front.
- No "shortcuts" slot in the header row (there is no such feature today).
- Opening another project from the header menu puts the pane's tabs of the old project back into
  that project's memory and brings the new project's tabs in; tabs of other projects stay.
- One New thread tab per pane, starting in the pane's project; the floating panel is one project pane
  that does not split; pins stay one list per window, each pane running them for its own project.
- A thread records its project as the id of its host project (the catalog maps it across hosts); its
  host is kept by the window from the link it came from, not sent on the wire; threads opened by
  outside ACP clients stay hidden; at the contract step an older daemon is asked to update.
- The folder record is renamed `Folder` (git worktrees included), on the wire too, with old and new
  names accepted during the change (tool names such as `create_workspace` included).
- **Rules**: R12 (the pane's project and tabs are never worked out from the tab in front; pane tools
  read the pane's own state, not the window's current workspace; windows are not fixed to a folder;
  one window factory) and TP1–TP3 (a thread's host, folder and project are read only through the
  threads feature; `projectOfSession` only inside it; no new uses of the retired `Workspace` names) are
  accepted, starting from the baselines the plans measured (R12: 8, 6, 3 and 1 files; TP1: 43 files;
  TP2: 3 files; TP3: counted at step W0). Baselines only go down.

# Follow-up decisions (2026-12-06)

Accepted by the person on 2026-12-06 after the first leaves of the
[project panes plan](../refactor/plan/project-panes.md); recorded by the agent.

- **Moves are followed by the ratchet**: a file git sees as renamed keeps its known baseline entries
  ([rules](../refactor/rules.md#baselines-only-go-down)).
- **P1 is split**: session-store's layout operations move out first, so that it stops importing the two
  layout stores; then the stores move into `features/layout`. No rule changes (a store reached through a
  feature's `index.ts` would hide its store-to-store imports from R8).
- **P4**: the five pane-tool readers of the window's workspace move to the behaviour-changing leaves
  (P6c, P8c, P9); `UsageLimitsSegment`, the status bar's usage meter, moves to `components/status-bar/`
  and its R12 entry goes with it.
- **R12 accepts one exception**: `R12-no-front-tab-context` accepts an `// arch-exception:` comment naming
  this accepted decision in the saved-layout migration file only
  (`apps/desktop/src/features/layout/model/layout-migration.ts`), which reads the old front tab once, as the
  [project panes spec](../specs/project-panes.md#migration-of-saved-layouts) says. Anywhere else the comment
  has no effect on R12.
- **The UI calls a split area a pane** (the person, 2026-12-06): where the UI names the split area
  itself rather than its project, it says **pane** (Japanese ペイン): `Pane actions` (ペインの操作),
  `Close pane` (ペインを閉じる), `Empty pane` (空のペイン), `Show in this pane` (このペインで表示), and
  the tour and command descriptions that spoke of a workspace beside or at the edge of another. This
  amends point 7's "the UI says project" for those words; a pane's header still shows its project.

# Follow-up decisions (2026-12-07)

Decided by the person on 2026-12-07; recorded by the agent.

- **A pane is its project's workplace**: "プロジェクト（ペイン）はそのプロジェクトの作業場所なので、プロジェクトが
  置き換わったらタブも全部入れ替わりますよね？" When a pane's project changes (header menu, a project dropped on
  it, or a thread opened from the sidebar whose project has no pane), the pane's whole tab set, tabs of other
  projects and the New thread tab included, goes into the old project's memory and the new project's
  remembered set comes in. This supersedes "tabs of other projects stay" in the 2026-12-05 follow-ups and "the
  tabs it had stay as tabs of another project" in point 4, and it settles which New thread tab a switched pane
  has: each project's set has its own.
- **A split that makes a new pane moves the focus to it.**

---
type: Decision
title: "A workspace belongs to a project; a thread holds its host and folder"
description: "Draft: a workspace (a split area of a window) is tied to a project, not to a host or a folder; a thread keeps its host, folder and agent settings as its own; every window, pop-outs included, has the same splittable workspaces."
status: draft
tags: [architecture, workspaces, threads, projects, hosts, windows]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
---

# Context

The person has always meant a **workspace** to be a split area of the window and nothing else, and
wants a workspace tied to a **project**. The [vocabulary decision](refactor-vocabulary.md) already
says so (workspace = split area; worktree or folder = a place on disk), but the code and the
[workspaces spec](../specs/panes-as-workspaces.md) grew the other way:

1. **A workspace has no identity of its own.** It is not saved; its context is worked out each time
   from the tab in front, and a tab belongs to the **folder** (code: `Workspace`, a main checkout,
   worktree or scratch folder) it was opened in. Opening a terminal of another host from a
   workspace's `+` opens it in a folder of that host, the tab comes to the front, and the whole
   workspace switches to that folder's tabs, hiding the ones the person was working with.
2. **A pop-out window is a special case**: it is fixed to one folder, cannot be split, and draws
   the standard Windows title bar because only the main window gets Zomfy's own.
3. **A thread does not hold its host.** A thread keeps its folder (`workspaceId`, `cwd`) and its
   agent settings, but its host is whichever daemon stores it; the window adds `hostId` from where
   the record came from.
4. **One word, two things.** `Workspace` in the code is a folder, "workspace" in the person's words
   (and the UI) is a split area, which is how a split area came to be keyed by a folder.

Each point was a local fix that made sense alone; together they make every new tab, window and host
feature re-derive "where am I" in its own way.

```mermaid
flowchart LR
  subgraph Today
    W1[Window] --> P1[Workspace: split area] --> T1[Tabs]
    P1 -. "worked out from the front tab's" .-> F1[Folder]
    T1 -.-> Th1[Thread] -.-> F1
    D1[Host daemon] --> Th1
  end
  subgraph Proposed
    W2[Any window] --> P2[Workspace: split area] --> T2[Tabs]
    P2 --> Pr2[Project]
    T2 -.-> Th2[Thread]
    Th2 --> H2[Host] & F2[Folder] & S2[Agent settings]
    F2 -.-> Pr2
  end
```

# Decision (draft: each point needs the person's choice)

## 1. A workspace has a project of its own

A workspace stores its project (or **No project**) as its own state, saved with the layout. It is no
longer worked out from the tab in front, and no host or folder is part of it.

- **How it gets its project**, recommended: from what opens it (a new workspace made by opening a
  thread, a project card or a split takes that thing's project), and the person can change it from
  the workspace's header. Alternative: the person always picks it.
- **What it shows**: the tabs of its project, whatever host or folder each runs on (a WSL terminal of
  the project sits next to its Windows threads). Browser tabs show in any workspace.

## 2. Opening something of another project

When the person opens a thread of project B in a workspace of project A:

- **a. Recommended: B's workspace comes forward.** If a workspace of B is open in the window it is
  focused; otherwise the current workspace switches to B and keeps A's tabs to bring back, as today
  but by project, not by folder.
- b. It always opens a new split for B.
- c. It opens in A's workspace as a guest tab.

## 3. The `+` of a workspace opens things in its project

A terminal, file or agent opened from a workspace's `+` belongs to that workspace's project. A shell
on a host opens in the project's location on that host; on a host where the project is not set up,
recommended: in that host's default folder, still in this workspace (the tab says which host and
folder it runs in). Nothing opened from `+` switches the workspace.

## 4. A thread holds its host, folder and agent settings

A thread's record states its host, folder and working directory and its agent settings as its own;
the window stops inferring the host from where the record came from. Moving a thread to another
folder of the same host stays possible. Moving a thread to another host is **not** part of this
decision (its transcript and agent session live on that host's daemon); recommended: later, as
"continue on another host" if it is wanted.

## 5. Every window is the same

A pop-out window has the same workspaces as the main window: it can be split, each split has its
own project, its layout is saved with the window, tabs move between windows, and it draws Zomfy's own
title bar.

## 6. The code says what the person says

As decided in [refactor-vocabulary](refactor-vocabulary.md): `Workspace` in the code, protocol and
stores is renamed to **Worktree** (git) or **Folder** (non-git), by codemod and expand/contract in the
protocol, so that "workspace" means only the split area. Recommended: the desktop part first (with
points 1–3), the protocol rename as its own step.

# Consequences

- The two reported problems go away at their cause: a terminal of another host no longer switches
  the workspace (points 1 and 3), and a pop-out window can be split and gets the right title bar
  (point 5).
- `resolvePaneContext` and the "set" rules of the workspaces spec are replaced by a stored project
  per workspace; the spec is rewritten and existing layouts are migrated (a workspace takes the
  project of the tab it showed in front).
- The thread records gain an explicit host; the protocol change goes through expand/contract.
- The work follows the `structured-refactor` skill: this decision first, then the spec, rules for the
  new boundaries (a workspace reads its project, never a folder; only the threads feature reads a
  thread's host and folder), then small steps.

# Not decided here

Moving threads between hosts; how projects themselves are set up across hosts (unchanged, see
[projects-across-hosts](../specs/projects-across-hosts.md)).

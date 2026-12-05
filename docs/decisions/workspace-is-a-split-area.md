---
type: Decision
title: "A workspace is only a split area; a thread holds its host and folder; workspaces can be saved and restored"
description: "Draft: a workspace (a split area of a window) holds only its tabs, never a project, host or folder; a thread keeps its host, folder and agent settings as its own; the person saves a workspace from its ⋯ menu and restores it later; every window, pop-outs included, has the same splittable workspaces."
status: draft
tags: [architecture, workspaces, threads, projects, hosts, windows]
generated: { by: "claude-code/opus-5.5", at: "2026-12-05T00:00:00Z" }
---

# Context

The person has always meant a **workspace** to be a split area of the window and nothing else. The
[vocabulary decision](refactor-vocabulary.md) already says so (workspace = split area; worktree or
folder = a place on disk), but the code and the [workspaces spec](../specs/panes-as-workspaces.md)
grew the other way:

1. **A workspace takes on a folder it does not own.** It is not saved; its context is worked out
   each time from the tab in front, and a tab belongs to the **folder** (code: `Workspace`, a main
   checkout, worktree or scratch folder) it was opened in. Opening a terminal of another host from a
   workspace's `+` opens it in a folder of that host, the tab comes to the front, and the whole
   workspace switches to that folder's tabs, hiding the ones the person was working with.
2. **A pop-out window is a special case**: it is fixed to one folder, cannot be split, and draws
   the standard Windows title bar because only the main window gets Zomfy's own.
3. **A thread does not hold its host.** A thread keeps its folder (`workspaceId`, `cwd`) and its
   agent settings, but its host is whichever daemon stores it; the window adds `hostId` from where
   the record came from.
4. **One word, two things.** `Workspace` in the code is a folder, "workspace" in the person's words
   (and the UI) is a split area, which is how a split area came to be keyed by a folder.

Tying a workspace to a project instead was considered and dropped: a workspace would then have to
decide what happens to tabs of other projects, threads of no project, and a project set up on several
hosts, which brings back the same switching under another name. What the person wanted from it, a
group of tabs to come back to, is better served by saving a workspace.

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
    T2 -.-> Th2[Thread]
    Th2 --> H2[Host] & F2[Folder] & S2[Agent settings]
    F2 -.-> Pr2[Project]
    P2 -. "save / restore" .-> SW[Saved workspace]
  end
```

# Decision (draft: each point needs the person's choice)

## 1. A workspace holds only its tabs

A workspace is a split area with its own list of tabs, saved with the window's layout. It has no
project, host or folder, and nothing about it is worked out from the tab in front. The "sets" of the
workspaces spec (one tab list per folder, switched by the tab in front) go away: a workspace shows
the tabs that are in it, whatever project, host or folder each one runs in.

## 2. Opening a thread from the sidebar

Recommended: if the thread's tab is open in a workspace of the window, that tab comes to the front
there; otherwise it opens as a new tab in the focused workspace. No other tab is hidden or moved.

## 3. The `+` and the right sidebar take their starting point from the tab in front

What the `+` opens starts from the tab in front: a shell opens on that tab's host in its folder, a
new thread starts in its project and host, and the right sidebar shows its project. These are only
starting points (the `+` still lists every host); nothing opened from `+` changes the workspace.
With no tab in front (an empty workspace, a browser tab), the starting point is the last one used in
the window, else this computer's default.

## 4. Save and restore a workspace

- **Save**: the workspace's ⋯ menu has `Save workspace…`, which asks for a name (the front tab's
  project name filled in) and saves the workspace's tabs: which threads, terminals (as a new shell on
  the same host, folder and shell), files, panels and browser pages, in their order, with the one in
  front. A saved workspace can be saved again (updated) or renamed and deleted.
- **Restore**, recommended: the same ⋯ menu's `Open saved workspace` lists them, and the command
  palette finds them by name; restoring opens it as a new split beside the focused workspace (or
  fills an empty one). Threads that no longer exist, or are on a host that is not connected, show as
  unavailable tabs instead of being dropped.
- Saved workspaces live on this computer (the desktop's own settings), not in any daemon.

## 5. A thread holds its host, folder and agent settings

A thread's record states its host, folder and working directory and its agent settings as its own;
the window stops inferring the host from where the record came from. Moving a thread to another
folder of the same host stays possible. Moving a thread to another host is not part of this decision
(its transcript and agent session live on that host's daemon).

## 6. Every window is the same

A pop-out window has the same workspaces as the main window: it can be split, its layout is saved
with the window, tabs move between windows, and it draws Zomfy's own title bar.

## 7. The code says what the person says

As decided in [refactor-vocabulary](refactor-vocabulary.md): `Workspace` in the code, protocol and
stores is renamed to **Worktree** (git) or **Folder** (non-git), by codemod and expand/contract in the
protocol, so that "workspace" means only the split area. Recommended: the desktop part with points
1–4, the protocol rename as its own step.

# Consequences

- The two reported problems go away at their cause: a terminal of another host no longer switches
  the workspace (points 1 and 3), and a pop-out window can be split and gets the right title bar
  (point 6).
- `resolvePaneContext` and the "set" rules of the workspaces spec are removed; the spec is rewritten
  and existing layouts are migrated (each workspace keeps the tabs it showed).
- The thread records gain an explicit host; the protocol change goes through expand/contract.
- The work follows the `structured-refactor` skill: this decision first, then the specs, rules for the
  new boundaries (a workspace never reads a folder, host or project; only the threads feature reads a
  thread's host and folder), then small steps.

# Not decided here

Moving threads between hosts; how projects are set up across hosts (unchanged, see
[projects-across-hosts](../specs/projects-across-hosts.md)).

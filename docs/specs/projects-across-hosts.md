---
type: Spec
title: A project lives on hosts; each thread picks its host
description: A project is one thing set up on one or more hosts; the New thread screen picks the host beside the project every time, a host without the project offers to set it up there (clone its remote or pick a folder), and the project card's menu keeps only project actions, with worktrees left to Zomfy and its agents.
status: stable
x-zomfy-implementation: done
tags: [desktop, projects, hosts, sidebar, chat]
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T03:00:00Z" }
---

# Problem

A project's "…" menu on its sidebar card read as a worktree manager: New workspace…, Clean up
workspaces…, New thread in its own worktree, New thread in the main checkout, Add workspace on
another host…. "Workspace" there is Orca's word for a folder or git worktree; in Zomfy the person
calls a split area of the window a workspace, and a worktree is something Zomfy and its agents
make and tidy for a thread, not something to manage by hand.

Where a thread runs was also hard to choose: the New thread screen showed a host only for a
project already on several hosts, or for a thread of no project, and putting a project on another
host meant "Add workspace on another host…" in that menu.

# The model

## What a project is across hosts

- A **host** is a machine Zomfy's daemon runs on: this computer, a WSL distro, an SSH or remote
  host. Each host's daemon keeps its own **host projects** (a repository or folder on that host,
  `Project` in `packages/protocol/src/workspaces.ts`), their worktrees ("workspaces" in the code)
  and the threads that run in them.
- A **project** is what the person works on, whatever hosts hold it: one entry of the **project
  catalog** (`packages/protocol/src/project-catalog.ts`), kept by this computer's daemon. Its
  **locations** are the host projects that hold it, at most one per host in practice; the first is
  its main location (its name, its workflows, where its lead agent runs). The sidebar shows one card
  per catalog project, whatever hosts it is on, and no host on the card; the project picker one row.
- A project is **set up on a host** when one of its locations is on that host: the repository
  cloned there, or a folder added there, and placed in the project
  (`projectCatalogPlace`).

## When two host projects are the same project

Two host projects are one project when they are locations of one catalog entry; nothing else in
the window (the sidebar's cards, the project picker, the New thread screen) groups them. What puts
them in one entry:

- **Set up from the project**: the setup dialog places what it adds or clones into the project.
- **The same remote**: a git host project that the catalog holds on its own, whose GitHub or
  GitLab remote (`hostingRemoteOf` on its folder: provider, host and repository path, compared
  without case) is the remote of a project on another host, joins that project, so a repository
  cloned on two hosts by hand is one card. The window reads each git host project's remote once
  per run (`stores/project-catalog-store.ts`), and matches in the hosts' order: the host listed
  first keeps the main location.
- It joins **once**: this computer remembers each location it has looked at
  (`localStorage`, `zomfy.catalogRemoteMatched`), so **Detach from {project}** stays detached.
  A host project never joins a project that already has a location on its own host, and a folder
  project or one with no GitHub or GitLab remote joins only by hand.
- A name alone (two folders both called `app`) never makes them one.

## What "a thread runs on host H in project P" means

- The thread is a session of H's daemon, in a workspace of H: for a git project, a worktree of its
  own that Zomfy makes from the host project's main checkout when the thread starts
  (`workspaceCreate`), for a folder project the folder itself, for no project a scratch folder
  (`workspaceCreateScratch`).
- That workspace belongs to the host project of H that is P's location on H. H's daemon knows only
  its host project; the catalog on this computer is what makes it P.
- Nothing else is needed in the daemons: setting P up on H is the existing add or clone on H
  (`projectAdd`, `projectClone`, with the per-project account) followed by placing the new host
  project into P's catalog entry. What the daemons do not have, and this spec does not add: a
  catalog shared between computers (another computer connecting to H sees H's host project alone),
  and moving a running thread between hosts.

## Worktrees are Zomfy's, not the person's

- A git project's thread still gets a worktree of its own when it starts, and Zomfy's automatic
  cleanup still removes merged and idle ones
  ([worktree-skills-and-storage](worktree-skills-and-storage.md)). Agents keep making, finishing
  and cleaning worktrees through the harness tools (`create_workspace`, `split_work`,
  `finish_worktree`).
- The person-facing menus offer no worktree operations beyond opening or deleting a worktree no
  thread works in (the card menu's Branches with no thread). The words "workspace" and "worktree"
  do not name a folder in the project card's menu or on the New thread screen.

# The New thread screen

Under the composer, where the thread starts reads as two chips side by side:

```
[□ storefront ⌃]  [▭ This computer ⌃]
```

- **Project** (as before): No project, every project once, then Add, Clone and Create. A project on
  several hosts is one row; the chip no longer lists its hosts.
- **Host**, always shown, every time, even with one host: the host's machine icon (monitor for this
  computer, penguin for WSL or Linux, server for others) and its short name. Its menu lists every
  connected host. With a project picked, each row is marked by whether the project is set up there:
  a filled dot for a host that has it, a hollow dashed one for a host that does not. No sentence
  says which is which; the tooltip of a hollow row says "Not set up on {host}".
- **Defaults**: the host last chosen here when it is connected, else the Default host setting.
  Picking a project keeps the chosen host when the project is set up there; else the host moves to
  where the project is (the Default host when it is there, else its main location's host).
- **Picking a host the project is not on** opens the **setup dialog** for that project on that host.
  When it finishes, the new location is picked and the thread starts there when sent; cancelled, the
  host goes back to where it was.
- With No project, the thread starts in a scratch folder on the chosen host.
- When the screen came from a workspace (the chip shows the workspace's project), the host chip
  shows that workspace's host; picking another host leaves the workspace for the project and goes
  on as above.

## The setup dialog

The same dialog as Add a project ([add-project-dialog](add-project-dialog.md)), opened for one
project on one host:

- Title: "Set up {project} on {host}". No host row (the host is fixed), no New repository tab, no
  Import or "On another machine".
- **Clone** (the first tab for a git project with a remote; Open folder comes first otherwise):
  the repository URL prefilled from the project's remote (`https://<host>/<owner>/<repo>.git`, from the main location's remote as the daemon reads
  it), the folder name its repository's name, Clone into the host's default folder (`~/zomfy`),
  and the account prefilled with the project's own account when the host has it. No display name
  field: the project keeps its name.
- **Open folder**: a folder already on the host (a clone made earlier, a copy of a folder project).
- Submitting adds or clones on that host and places it in the project; the window does not move to
  it (the New thread screen stays in front, the new location picked).
- A folder project offers Open folder only.

# The project card's menu

The "…" on a project's sidebar card keeps what acts on the project:

- Project settings…
- Workflows…
- Branches with no thread › — only when the project has worktrees no thread works in (on any of
  its hosts): one item per worktree, a branch mark and its branch. Choosing it opens the worktree
  as its sidebar row used to (`selectWorkspace`); the bin at the item's end opens the usual Delete
  confirmation for that worktree (`DeleteWorkspaceDialog`). The main checkout is never listed.
- Open in (app) ›, Copy path
- Remove project

Gone: New workspace…, Clean up workspaces…, New thread in its own worktree, New thread in the main
checkout, Add workspace on another host…, and each other host's "New workspace there…". A project
on several hosts keeps, per other host, its Project settings… and Detach from {project}. The card's
`+` opens the New thread screen with the project picked, so the host is chosen there.

# What it does not do

- No catalog shared between computers; no moving a thread to another host once it runs.
- No removing a project from one host from the card (Detach takes a location out of the project;
  Project settings of that host's copy removes it there).
- The Add a project dialog itself is unchanged apart from the setup mode.

# Acceptance

- The New thread screen always shows the host chip beside the project chip, with one host too.
- With storefront set up on this computer only and a second host connected: picking that host opens
  "Set up storefront on {host}" with the clone URL prefilled; Cancel puts the host back.
- The decision (set up or not, which location, where the host goes when a project is picked) has
  unit tests.
- The project card's "…" lists Project settings, Workflows, Open in, Copy path and Remove project,
  and Branches with no thread only when there are some; its `+` opens the New thread screen with the
  project picked.
- `bun run typecheck` and the tests pass.

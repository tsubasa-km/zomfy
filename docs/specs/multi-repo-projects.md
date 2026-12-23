---
type: Spec
title: Projects that hold several repositories, and worktrees that keep their layout
description: A project can list more repositories or folders beside its own, at paths relative to it; a thread's worktree is one folder that mirrors that layout, with real git worktrees for the repositories the thread changes and read-only links to the main checkouts for the rest, setup per repository, and finish and cleanup per repository that never delete through a link.
status: stable
x-zomfy-implementation: done
tags: [projects, worktrees, daemon, desktop, harness-tools]
generated: { by: "claude-code/opus-5.5", at: "2026-12-02T00:00:00Z" }
---

# Problem

Some work spans repositories that only make sense side by side. `C:\dev\kageyama` is a git
repository whose `.gitignore` leaves out two nested repositories, `lambda-migration\` and
`cloudbizsystem\` (legacy code); `lambda-migration`'s scripts reach `../cloudbizsystem`.

Today Zomfy knows one repository per project. Registered as its own project, `lambda-migration`'s
worktrees land in `~/zomfy/workspaces/lambda-migration/<name>`, where `../cloudbizsystem` does not
exist, so its scripts fall back to an absolute path into the main checkout; a worktree of the outer
`kageyama` repository has neither nested repository at all.

# Who it is for

The person whose project is several repositories (or a repository plus plain folders) laid out
together on disk, and the agents working in that project's threads.

# The model

A project keeps its folder (`Project.path`, as today) and may list **repositories**: more git
repositories or plain folders, each at a path relative to the project's folder.

```text
Project kageyama            path C:\dev\kageyama          (the project's own folder, ".")
  repos                     lambda-migration               git
                            cloudbizsystem                 git
  startRepo                 lambda-migration               where new threads start
```

- `Project.repos?: ProjectRepo[]`, each `{ path, kind: 'git' | 'folder', setup? }`. `path` is
  relative to the project's folder with `/` separators and may climb (`../cloudbizsystem`), so the
  existing `lambda-migration` project can take its sibling without being re-added. The project's
  own folder is always the first repository, written `.`; it is never listed in `repos`.
- `Project.startRepo?: string`: the repository new threads start in; unset is `.`.
- A project with no `repos` is a one-repository project and behaves exactly as before: same
  worktree root, same paths, same finish, same cleanup. Nothing stored is migrated.
- A repository's path must be a folder on the host, not the project's own folder, not listed twice,
  and not inside another repository's tracked files (a nested repository has to be ignored by the
  repository around it, as `kageyama` ignores its two).
- Repositories are per host location: on a project that spans hosts
  ([projects-across-hosts](projects-across-hosts.md)) each host's record has its own list.
- Relocating the project ([relocate_project](projects-across-hosts.md)) moves the repositories with
  it, since their paths are relative.

# A thread's worktree

The **layout root** is the deepest folder holding the project's folder and every repository
(`C:\dev\kageyama` in both examples above). A thread's worktree is one folder that stands for it:

```text
~/.zomfy/worktrees/kageyama/fix-login/           = C:\dev\kageyama           checkout (detached, read-only)
~/.zomfy/worktrees/kageyama/fix-login/lambda-migration   git worktree, branch you/fix-login   ← the agent's folder
~/.zomfy/worktrees/kageyama/fix-login/cloudbizsystem     link → C:\dev\kageyama\cloudbizsystem (read-only)
```

- Where: `<worktree root>/<project>/<name>/`, the worktree root being the project's own setting
  (Project Settings › worktree location) or, for a project with repositories, `~/.zomfy/worktrees`:
  shorter than `~/zomfy/workspaces`, since every repository nests one level deeper and Windows
  paths stop at 260 characters. `<name>` is cut to 24 characters.
- Each repository sits at its path relative to the layout root, in one of three ways:
  - **worktree**: `git worktree add -b <branch> <place> <base>`, for the repositories the thread
    changes. Every one gets the same branch name (`<user>/<name>`), each in its own repository.
  - **checkout**: `git worktree add --detach`, for a repository the thread does not change but that
    holds one it does (a link cannot hold a worktree). Read-only until claimed: the agent is told so,
    but it is not fenced by path, since the thread's own worktree lies inside it.
  - **link**: a link to the repository's main checkout (a directory junction on Windows, which
    needs no administrator; a symlink elsewhere), for everything else and for plain folders.
    Read-only: writing through it would change the main checkout. Claude chats are refused file
    writes through a link or into the main checkouts it reaches (the path guards of
    `worktree-claims.ts`); other agents are only told, as with other chats' worktrees.
  - A folder on the way that is no repository (the layout root when the project is
    `lambda-migration` with `../cloudbizsystem`) is a plain folder.
- Which repositories are worktrees: the one the thread starts in, plus any the creator names
  (`create_worktree`'s `repos`). Everything else is linked. Checking out every repository would
  cost a worktree, its dependencies and its setup per repository per thread (legacy code included)
  for work that mostly touches one; a link costs nothing and a claim turns it into a worktree
  within the turn.
- Order: outermost first, so a nested repository's worktree goes inside its holder's checkout.
- The thread's workspace (`Workspace.path`) is the start repository's place; its branch is that
  repository's branch. `Workspace.layout` records the layout root and each repository's place, way
  and branch.
- Base: the start repository branches from the composer's base (or a parent's branch, as today);
  the others from their own default base.
- Starting from an existing branch is not offered in a project with repositories yet; it says so.

## Claiming a repository later

`claim_worktree` takes a `repo` (a repository path as the layout lists it): a link is replaced by a
worktree on the thread's branch name, a checkout switches to a new branch in place; that
repository's setup runs to the end; the thread's instructions list it as changeable from then on.
A claimed repository stays the thread's until the thread is finished. Claiming another thread's
worktree works as before.

## Setup per repository

Each repository's setup is its own `.zomfy/scripts.yaml` (else `orca.yaml`) script read from its worktree, then its
`setup` from Project Settings (the project's own folder keeps today's setup and archive fields). It
runs in that repository's worktree, with `ZOMFY_ROOT_PATH` its main checkout, `ZOMFY_WORKTREE_PATH`
its worktree and `ZOMFY_LAYOUT_ROOT` the thread's folder. A thread made from the window runs each in
a terminal of its own; claims, split parts and workflows run them unattended. Links and checkouts
run nothing.

## What the agent is told

The agent starts in its repository's place, so `../cloudbizsystem` resolves. Its instructions list
the layout: each repository with its folder and whether it is a worktree on a branch it may change,
or a read-only link or checkout it can claim with `claim_worktree`.

# Finishing and cleanup

- `finish_worktree` works per repository: every worktree repository must be committed; each one
  with commits its main checkout's branch lacks is merged into it (or pushed and opened as a pull
  request), the others are left alone. Every check runs before the first merge; a conflict in one
  repository after another merged says which merged and which did not, and calling again finishes
  the rest.
- Removing the thread's worktree (after a merge, by the person, by the cleanup policy) removes every
  link first, as a link, and checks the main checkout is still there; then the worktrees innermost
  first with `git worktree remove` (refusing on changes as today, before anything is deleted); then
  whatever is left of the folder, after one more pass that unlinks any link found in it. Nothing is
  ever deleted through a link.
- Merged means every worktree repository is merged into its main checkout's branch and clean;
  sizes count the thread's folder without following links. Archive scripts run per worktree
  repository.
- Branches are deleted per repository, with today's rules (`-d` unless forced).

# The window

- **Project Settings › Repositories**: the project's folder first, then each repository as a row:
  git or folder icon, its relative path, its setup command, a remove button; the start repository's
  row carries the filled home mark, and clicking another row's mark makes it the start. **Add
  repository…** picks a folder (Browse, or a typed path). Nested git repositories found under the
  project's folder (three levels, skipping `node_modules`, `.git` and worktrees) that are not
  listed yet show below as dashed rows with a plus.
- **Add a project**, opening a folder: when the folder holds nested git repositories, they show under
  the folder line as dashed chips; clicking one includes it (solid, checked). Included ones become
  the new project's repositories.

# Harness tools

- `list_projects` lists a project's repositories and, per workspace, the layout.
- `create_worktree` takes `startIn` (the repository the agent starts in) and `repos` (more
  repositories to check out as worktrees from the start).
- `claim_worktree` takes `repo`, as above; `workspaceId` is then optional (this thread's own).
- `finish_worktree` finishes every worktree repository, as above.
- `split_work` in a project with repositories: each part gets the same layout, changing only the
  start repository, which is what is merged back.

# Out of scope

- Repositories on another host than the project.
- Submodules (they are part of their repository's files already).
- Linking the project folder's other top-level entries into a plain layout root.

# Acceptance

- A project with no repositories creates, finishes and removes worktrees exactly as before (the
  existing tests pass unchanged).
- With temp repositories: a nested layout puts the start repository's worktree at its relative
  place on a new branch, a holder repository as a detached checkout, the others as links; relative
  paths between them resolve.
- Removing it unlinks the links and leaves every main checkout and its files in place, also when
  the layout root folder is removed by the leftover sweep.
- Claiming a linked repository replaces the link with a worktree on a branch.
- Finishing with one repository changed merges that one and leaves the other repositories' main
  checkouts untouched.
- A `state.json` from before loads with every project a one-repository project.
- Project Settings shows the repositories, the found ones and the start mark (checked in a preview).

# Open questions

None; the person agreed the design in the request (2026-12-02): a project is a set of
repositories, worktrees mirror the layout, links for what is only read.

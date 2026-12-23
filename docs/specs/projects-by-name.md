---
type: Spec
title: Start a project from a name
description: A new project needs only a name and a folder name; it is created under the host's Projects folder with no folder picking, no remote and no GitHub account, and each host's Projects folder is set once in Settings.
status: stable
x-zomfy-implementation: done
tags: [projects, desktop, daemon, settings, hosting, agents]
generated: { by: "claude-code/opus-5.6", at: "2026-12-23T00:00:00Z" }
---

# Problem

Starting a project means picking a directory. The Add a project dialog
([add-project-dialog](add-project-dialog.md)) opens on **Open folder**, and creating from a name is
its third tab. The parent folders are fixed (`~/zomfy/projects` for a new repository, `~/zomfy` for a
clone); a parent picked in the dialog is forgotten when it closes. People who keep their projects
elsewhere (`C:\dev`, `~/projects`) pick it every time.

Creating also stops on things the person should not have to think about: a folder of that name with
files in it, or no git `user.name` / `user.email`. An agent asked to make a project cannot:
`add_project` only adds a folder that already exists.

# Who it is for

The person starting something new, on any connected host, who has not decided on (and may never want)
a repository on GitHub.

# What it does

## 1. The Projects folder of each host

- `HostSettings` gains `projectsFolder?: string`: the parent of everything Zomfy creates or clones
  on that host. Unset is `~/zomfy/projects`, for clones too (they went to `~/zomfy`).
- Settings › Hosts shows **Projects folder** on each connected host's card: the path, a Browse button
  where a native picker reaches the host (this computer, WSL), and the parents most of the host's
  projects already sit in as suggestions (`C:\dev`). Picking a suggestion sets it.
- `~` is expanded on the host. The path must be absolute; one that does not exist is created when the
  first project goes there. A path that cannot be used is refused where it is typed, with the reason.
- Changing it moves nothing: projects stay where they are, and worktrees keep their own location
  (`~/zomfy/workspaces`, or the project's Worktree location).
- `projectCreationDefaults` returns this one folder in place of `createParent` and `cloneParent`.
- The relay setup's own clone of Zomfy stays at `~/zomfy/zomfy` whatever the setting is. Following the
  setting, it could find the person's own checkout in the way (`C:\dev\Zomfy`) and use that.

## 2. The dialog

```
Add a project                                              [x]
(●This computer) (○WSL)
Name    [ 見積ツール                                        ]
Folder  [ estimate-tool                                 ] [📁]
📁 C:\dev\estimate-tool
Import…                                     [Cancel] [Create]
```

The three tabs go. The host row stays as it is.

- **Name**, focused: the project's display name, in any language. Left empty, the project shows under
  its folder's name.
- **Folder**, required: the folder's name under the host's Projects folder. Zomfy never derives it from
  Name, so a Japanese name never becomes a Japanese folder unnoticed. Create stays disabled while it is
  empty; the checks on a clone's folder name apply.
- The line under the fields is the full path that will be made.
- What is entered decides what the button does:

| Entered | Button | What happens |
| --- | --- | --- |
| A folder name nothing has | **Create** | The folder is made and becomes the project |
| The name of an empty folder | **Create** | That folder becomes the project |
| The name of a folder with files | **Open** | That folder is added as it is; nothing in it changes |
| The name of a folder that is a project | **Open** | That project opens |
| A repository URL in Name or Folder | **Clone** | The URL moves to a line of its own, the field it was in is emptied and Folder gets the repository's name (one typed beside it stays); the account field shows as today |
| A path in Folder, or one picked with 📁 | **Open** | The folder is added, as Open folder does today, with its line saying what was found |

- After Create, the project's New thread tab is in front with the project picked and the composer
  focused.
- **Publish to GitHub** leaves the dialog (see 3).
- The project picker's and the sidebar's Add, Clone and Create entries become one, **New project…**.
  Setting a project up on another host keeps its own form of the dialog
  ([projects-across-hosts](projects-across-hosts.md)).

## 3. No remote needed

- A created project is a local git repository with a first commit. The dialog says nothing about git and
  nothing about a remote.
- No identity set: the repository gets a local one (`Zomfy`, `zomfy@localhost`), as
  [split_work](split-work.md) does; the person's global config is not touched.
- No git on the host: the project is a plain folder. Creating never fails for want of git.
- New threads work in the project's own folder (`newThreadWorktrees: false`), so what an agent makes is
  there at once. The switch in Project Settings turns worktrees on.
- Having no remote is not a problem to report: the Checks panel of such a project shows
  **Publish to GitHub** in place of "No remote" and Retry.
- **Publish to GitHub** (account, owner, visibility, as the dialog had) is in Project Settings and
  behind that button, for a git project with no remote. A failed publish changes nothing locally and
  says why.
- Without a remote there are no pull requests, no copy of the work elsewhere, and no cloning onto
  another host.

## 4. Agents create projects too

- A new harness tool **`create_project`**: `folder` (required), `name`, `hostId` (this computer when left
  out). It makes the same project as the dialog and returns its `projectId`, `folderId` and path. A
  folder with files is refused, pointing to `add_project`. It needs the person's approval where
  `add_project` does.
- `move_chat` may go to a project made this way, so a quick thread that turns into a project carries on
  there.
- The Master is refused it, as it is `add_project` ([One Master](master/overview.md)).

# What it does not do

- No romanising or translating of names into folder names.
- No moving or renaming of folders on disk, and no moving of existing projects into the Projects folder.
- No creating projects from the phone.
- No publishing to GitLab.

# Order of changes

1. The host setting, used by today's Create and Clone.
2. Creating without git identity, git or a remote (daemon), and publishing from Project Settings and the
   Checks panel.
3. The new dialog and its entry points; [add-project-dialog](add-project-dialog.md) is updated to it.
4. `create_project`.

# Acceptance

- With `C:\dev` set for this computer and `~/projects` for WSL, typing a name and a folder name and
  pressing Enter makes the project under the picked host's folder; no folder picker opens and no
  other question is asked. The settings survive a restart.
- With Folder empty, Create is disabled, whatever Name holds.
- A Japanese name with the folder `estimate-tool` shows the Japanese name everywhere and
  `estimate-tool` on disk.
- Creating works on a host with no git identity (global config unchanged) and on one with no git.
- A new thread in the created project writes into the project's folder, not a worktree.
- A folder with files is opened, never written to; a URL clones into the Projects folder; a path opens.
- The Checks panel of a project with no remote offers publishing and shows no error.
- With the Projects folder holding a checkout named `Zomfy`, the relay setup does not touch it.
- An agent's `create_project` makes the same project; the Master's call is refused.
- Preview screenshots of the dialog in each state of the table and of the setting, in light and dark.

# Decisions (2026-12-23)

The person's answers while this was drafted:

1. The parent folder is a setting of each host.
2. A project needs no remote, and none is asked for.
3. Folder names are typed by the person, not derived: a Japanese name must not become a folder name.
   Leaving Folder empty (with a dated name in its place) was considered and dropped; it is required.

# As built (2026-12-23)

- Setting a project up on another host is a dialog of its own (`SetUpProjectDialog.tsx`), not a mode of
  this one.
- A Name typed before a URL is entered in Folder is kept: it is the project's name, not the URL.
- An agent's remote, or one just published, is noticed at once: "no remote" is no longer cached.
- Not checked on a real WSL or SSH host, with the native folder picker, or against GitHub (a fake `gh`
  answered in the tests and the preview).

# Open questions

None.

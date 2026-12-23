---
type: Spec
title: The Add a project dialog
description: One compact dialog behind New project…, a name and a folder; what is entered decides whether its button creates, opens or clones, with the host as an inline choice shown only when there is more than one and the GitHub or GitLab account picked as the project is added.
status: stable
x-zomfy-implementation: done
tags: [projects, desktop, onboarding, hosting]
generated: { by: "claude-code/opus-5.6", at: "2026-12-23T00:00:00Z" }
---

# Problem

Adding a project should not start with choosing a way in. The dialog had a tab each for Open folder,
Clone and New repository; since [Start a project from a name](projects-by-name.md) it asks for a name
and a folder, and reads from them which of the three is meant.

# The dialog

One dialog, `sm:max-w-xl` (`NewProjectDialog.tsx`; what the fields mean is in
`lib/new-project-form.ts`). It explains nothing in sentences ([ui-principles.md](ui-principles.md)):
the only lines under the fields are where the project goes and what was found there.

```
Add a project                                              [x]
Where  (●This computer) (●WSL) (○devbox) (+)
Name     [ 見積ツール                                    ]
Folder   [ estimate-tool                             ] [📁]
         📁 C:\dev\estimate-tool
         what the folder is, when it is opened
Account  [ tsubasa-km ▾ ]          (when there is a GitHub/GitLab remote)
error line
Import…                                     [Cancel] [Create]
```

Every way in is one entry, **New project…**: the sidebar's `+`, the project picker, the Projects page,
the empty window pane and onboarding. The dialogs are mounted in pane windows too.

## Where: the host row

- Shown only when more than one host is known (this computer plus a WSL distro, an SSH or remote
  host). With one host nothing about hosts is shown, and the footer offers "On another machine…",
  which opens Connect SSH host.
- Each host is a small pill with a dot: green connected, a spinner while connecting, hollow not
  connected (its tooltip says "click to connect"). Clicking a connected host selects it; clicking a
  not-connected one connects it and selects it once connected. The round "+" opens Connect SSH
  host; the new host is selected when it connects. WSL distros the app has not started are listed as not connected.
- Default: the host the request names, else the active workspace's host when connected, else the
  Default host setting (`lib/default-host.ts`).
- Changing host keeps what was typed; paths and accounts are read again on the new host.

## The fields

- **Name**, focused: the project's display name (`Project.displayName`), optional. Sent only when it
  differs from the folder's name. A folder that is a project already keeps its own.
- **Folder**, required: a folder's name under the host's Projects folder (Settings › Hosts), a path
  (`~`, `/`, a drive or a share), or a repository URL. Never derived from Name. A name must not be empty,
  hold a path separator or a character Windows refuses (`<>:"/\|?*`, control characters), end in a dot,
  or be `.`, `..` or a reserved device name (`CON`, `NUL`, `COM1`…); the reason shows under the field.
- **📁** picks a folder where a native picker reaches the host (this computer, WSL); a folder of another
  host (a `\\wsl.localhost\` path) switches the host row to it.
- A **repository URL** pasted into Name or Folder, or typed there and left, moves to a line of its own
  with a button that removes it. The field that held it is emptied, and Folder gets the repository's name,
  unless a folder was typed beside it.
- The line under the fields is the full path, with an icon for what will happen there. A long one is
  shortened before its last folder.

## What the button does

The host is asked 300 ms after typing stops (`FolderInspection`: whether the folder exists, is empty,
is a project already, and its remote).

| Entered | Button |
| --- | --- |
| A folder name nothing has, or an empty folder's | **Create** |
| The name of a folder with files | **Open**: added as it is |
| The name of a folder that is a project | **Open**: that project opens, unchanged |
| A repository URL | **Clone**, into the Projects folder; disabled when the target exists or the host has no git |
| A path | **Open**; disabled when nothing is there |

- Enter submits from either field. Pressed before the host answered, it asks at once and goes on only
  when the answer is what the button says; the daemon refuses to create in a folder with files anyway.
- **Open** says what the folder is: "Git repository · github.com/owner/repo", "Git repository with no
  remote", "Not a Git repository: it opens as a folder, without worktrees" (amber), "No folder at this
  path on <host>" (red), or the name of the project it already is. Nested repositories show as chips
  ([multi-repo projects](multi-repo-projects.md)).
- After **Create**, the project's New thread tab is in front with the project picked and the composer
  focused. After Open and Clone the project's main checkout is shown, as before.
- While it works the dialog cannot be closed: an interrupted clone would leave a half-made folder.

## The account field

The same field as Project Settings' Account ([per-project accounts](project-hosting-accounts.md)), shown
only when the folder's remote or the URL points at GitHub or GitLab. With exactly one account for that
host it is shown read-only. It defaults to the CLI's active account; picking another sets the project's
`hostingAccount`, and a clone runs with it, so a private repository of a non-active account clones
without switching. "Add account…" opens an inline form for a GitLab token, or the terminal for a GitHub
sign-in, which closes the dialog.

## Beside it

- **Import…** in the footer opens the [Import dialog](import-dialog.md) on the chosen host.
- Setting a project up on another host has a dialog of its own, with Clone and Open folder
  ([projects-across-hosts](projects-across-hosts.md)).
- Publishing to GitHub is in Project Settings and the Checks panel ([projects-by-name](projects-by-name.md)).

# Out of scope

- Publishing to GitLab, templates (`.gitignore`, README) and choosing the default branch name.
- Browsing an SSH host's folders.

# Acceptance

- `bun test` in `apps/desktop` covers what each entry makes the button do, taking a URL out of a field,
  when the host row and the account field show, the account defaults, the folder name's checks and which
  display name is sent.
- `bun test` in `packages/daemon` covers what an inspected folder says.
- Preview screenshots of each row of the table, with one and with several hosts, in light and dark.

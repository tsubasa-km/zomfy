---
type: Spec
title: A repository's .zomfy folder shares its commands
description: A `.zomfy/` folder committed at a repository's root carries what everyone working in it shares, its quick commands and its worktree scripts; Zomfy reads it from the folder the pane's tools act on, never copies it, and shows its commands next to the person's own.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, projects, commands, worktrees]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
sources:
  - { id: pins, resource: "/specs/new-tab-menu-and-pins.md", title: "Spec: the + quick pick and pins" }
  - { id: panes, resource: "/specs/project-panes.md", title: "Spec: project panes" }
  - { id: multi, resource: "/specs/multi-repo-projects.md", title: "Spec: projects with several repositories" }
---

# Problem

Quick commands live on each host, in `~/.zomfy/quick-commands.json`, for everyone (`global`) or for one
project. Nothing a team shares travels with the repository: each person sets up the same "run the
tests" or "start the dev server" by hand, on every computer and host. VS Code solves this with a
`.vscode/` folder in the repository. The person asked for the same in Zomfy (2026-12-07) and chose a
`.zomfy/` folder over adding keys to the root `zomfy.yaml`.

# What it does

## The folder

A repository may commit a `.zomfy/` folder at its root. It holds only what everyone working in the
repository shares: nothing personal, no secrets, nothing Zomfy writes by itself.

| File | What it holds |
|---|---|
| `.zomfy/quick-commands.yaml` | The repository's quick commands |
| `.zomfy/scripts.yaml` | The worktree scripts: `setup` (after a worktree is made) and `archive` (before it is removed) |

`.zomfy/scripts.yaml` replaces the root `zomfy.yaml`, which is no longer read, so a repository's shared
Zomfy settings have one place (decided 2026-12-07; none of the person's projects had a `zomfy.yaml`, so
there is no fallback). Orca's root `orca.yaml` is still read when a repository
has no `.zomfy/scripts.yaml`, for Orca compatibility.

The file is the list of quick commands itself, with no key above it, so the one name of the feature,
quick commands, is the only one it uses (decided 2026-12-07: the file was `.zomfy/commands.yaml` with a
`commands:` key until then, never released).

```yaml
# .zomfy/quick-commands.yaml
- label: Tests
  run: bun test
- label: Dev server
  run: bun run dev
  enter: true          # the default; false types the command without running it
- label: Review the diff
  agent: claude        # an agent command: the prompt goes to a new thread of this chat agent
  prompt: Review the uncommitted changes for bugs.
```

```yaml
# .zomfy/scripts.yaml
setup: bun install
```

A command's `id` is its `label` unless it gives one (`id: tests`), so a pin keeps pointing at it when
the label is reworded.

## Where it is read from

From **the folder the pane's tools act on** ([project panes](project-panes.md)): the folder of the
pane's project's thread last in front, else the project's main checkout. So a branch that changes
`.zomfy/quick-commands.yaml` shows its own commands while its thread is in front. The scripts are read from
the worktree they run for, as today.

- In a project with several repositories ([multi-repo projects](multi-repo-projects.md)), the folder
  is the agent's repository's; each repository's `scripts.yaml` runs for its own worktree, as each
  `zomfy.yaml` did.
- A folder that is the host's home directory is never read: its `.zomfy` is Zomfy's own data.
- The daemon of the folder's host reads the file each time the quick pick or the header row needs it,
  and again when the file changes while a pane shows its commands. Nothing is copied into
  `quick-commands.json` or anywhere else: the file is the one owner of the repository's commands.

## What the person sees

- The `+` quick pick lists the repository's commands after the person's own, in the file's order,
  each with a small repository mark (show, don't tell).
- They can be pinned like any leaf, with the pin id `repo-command:<id>`. Such a pin acts on the pane's
  tools' folder; it is greyed when that folder's file has no command with the id (another project,
  another branch, no file), as any pin whose target is not there is today.
- They are not edited in the quick command dialog. `Edit` on one opens that folder's
  `.zomfy/quick-commands.yaml` in an editor tab; saving the file is the edit.
- A file that cannot be read shows the repository mark in the error colour at the top of its
  commands, with the parser's message on hover; clicking it opens the file. The person's own
  commands are unaffected.
- A command runs only when the person picks it or its pin, exactly like the person's own: a terminal
  command in a terminal tab in the tools' folder, an agent command as a new thread there.
- An agent command's `agent` is one of Zomfy's chat agents. One that is not (or a guarded one) is
  still listed, greyed with the reason on hover, and does not run; the daemon no longer drops it as
  a bad entry ([agents only as chats](agents-only-as-chats.md)).

## Not in this spec

- Workflows in `.zomfy/workflows/`: later, once commands have been used. Editing a workflow on the
  page would then write to the repository, which needs its own decision.
- Writing to `.zomfy/` from Zomfy's UI: [where a quick command is saved](quick-command-destinations.md).
- Pins, icons and layouts: personal, they stay on the person's computer.

# How

- Protocol: `quickCommandsList` takes the `folderId` of the tools' folder and returns the
  repository's commands with the person's, each marked `source: 'repo'` (with the file's path) or
  `'own'`; a file that cannot be read comes back as `repoError`. One commit on its own, before the
  daemon and the window use it.
- Daemon: one module reads and validates `.zomfy/quick-commands.yaml` (`Bun.YAML.parse`, unknown keys
  ignored, a bad entry dropped with its reason) and `.zomfy/scripts.yaml`; `project-hooks.ts` reads
  `scripts.yaml` in place of `zomfy.yaml`.
- Desktop: the quick pick and the header row ask for the commands of the tools' folder; the
  repository mark, the `repo-command:` pin, and `Edit` that opens the file.

# Acceptance

- A repository with `.zomfy/quick-commands.yaml`: its commands are in the `+` quick pick of a pane of that
  project, marked; running one opens a terminal in the tools' folder and runs it.
- A worktree whose branch changes the file shows the changed commands while its thread is in front;
  bringing a thread in the main checkout to the front shows the main checkout's.
- A pinned repository command is greyed in a pane of another project and in a No project pane.
- A broken file shows the error mark and leaves the person's own commands working.
- `.zomfy/scripts.yaml`'s `setup` runs when a worktree is made; a root `zomfy.yaml` is ignored;
  `orca.yaml` still runs when there is no `.zomfy/scripts.yaml`.
- A project at the home directory reads no `.zomfy/`.

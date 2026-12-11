---
type: Spec
title: Where a quick command is saved — everywhere, this project for me, or this project's repository
description: The quick command dialog saves a quick command to one of three places, picked with three icon buttons — everywhere (the host's own list), this project for the person (the same list, for one project), or this project's repository (.zomfy/quick-commands.yaml of the tools' folder, shared with everyone); every quick command shows where it lives with the same icon, and changing the place moves it.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, quick-commands, projects]
generated: { by: "claude-code/opus-5.5", at: "2026-12-09T00:00:00Z" }
sources:
  - { id: repo, resource: "/specs/repo-zomfy-folder.md", title: "Spec: a repository's .zomfy folder shares its commands" }
  - { id: pins, resource: "/specs/new-tab-menu-and-pins.md", title: "Spec: the + quick pick and pins" }
---

# Problem

A quick command made in the quick command dialog is saved in one of two places, both on the
person's side: the host's `~/.zomfy/quick-commands.json`, for every project (`global`) or for one
project. A repository's quick commands ([.zomfy folder](repo-zomfy-folder.md)) can only be written by
editing `.zomfy/quick-commands.yaml` by hand; the dialog cannot save there, and its Edit only opens
the file. The person asked (2026-12-07) for three places to save to, chosen in the dialog, with the
UI left to us. The feature is called quick commands everywhere (decided 2026-12-07), in the UI, the
code and both files.

# What it does

## Three places

| Place | Icon | Where it is written | Who sees it |
|---|---|---|---|
| Everywhere | globe | `~/.zomfy/quick-commands.json`, `scope: global` | The person, in every project on this host |
| This project, for me | person | `~/.zomfy/quick-commands.json`, `scope: project` | The person, in this project on this host |
| This project's repository | the repository mark | `.zomfy/quick-commands.yaml` of the pane's tools' folder | Everyone who works in the repository |

The first two are today's `Global` and `Project`; only the third is new.

## The dialog

- The dialog's scope row becomes three icon buttons, each with a short name under its icon
  (`Everywhere`, `Me`, `Repository`), one of them pressed; no sentence explains them.
- A new quick command starts in `This project, for me` in a project pane and in `Everywhere` in a No
  project pane, as today. In a No project pane, or in a folder that is not a git repository, the
  repository button is disabled.
- Changing the place of a saved quick command **moves** it: it is written to the new place and
  removed from the old one, in that order; if the write fails, nothing is removed.
- A repository's quick command opens in the same dialog as the others (no longer the file), with the
  file's path in small text under the place buttons and a button that opens the file in an editor
  tab.

## Writing the repository's file

- The daemon of the tools' folder's host writes `.zomfy/quick-commands.yaml` there. The file is a
  plain list of quick commands ([.zomfy folder](repo-zomfy-folder.md)); when `.zomfy/` or the file is
  missing, it is created with the one entry.
- It changes only the quick command it saves or removes: the other entries, their order, comments
  and blank lines stay as they were (the YAML document is edited in place, not parsed and dumped).
- `id` is written only when the label alone would not give a unique id.
- A file that cannot be read is never written: the repository button shows the error colour, and
  saving there is refused until the file is fixed.
- The change is an ordinary change of the working tree. Zomfy never commits it; the folder's git
  status shows it like any edited file, and the person or an agent commits it.

## Agent quick commands

A quick command of the agent kind starts a chat thread with its chat agent and sends its prompt,
wherever it is saved; the dialog's agent list offers only chat agents, and a saved one whose agent
is not a chat agent is greyed with the reason on hover ([agents only as chats](agents-only-as-chats.md)).

## Every list shows where a quick command lives

The quick commands menu, the `+` quick pick and the dialog show each quick command's place with the
same three icons, small and muted, beside its name, so the three kinds read apart at a glance. The
repository mark the menu and the quick pick show today becomes the third of these.

# How

- Protocol: `quickCommandSave` and `quickCommandRemove` accept a repository's quick command (the
  tools' folder's `folderId` and the entry), and a place that is the repository. One commit on its
  own.
- Daemon: the `.zomfy` module (`repo-zomfy-folder.ts`) gains save and remove, through a YAML library
  that edits a document in place (`yaml`, added to `packages/daemon` in a commit of its own; the
  person agreed on 2026-12-09); reading stays as it is.
- Desktop: the three place buttons and the move in `QuickCommandDialog`; the dialog opens a
  repository's quick commands; the place icon in the lists.

# Acceptance

- Saving a new quick command to each of the three places puts it in that place and nowhere else; the
  lists show it with that place's icon.
- Moving a quick command from `Me` to `Repository` adds it to `.zomfy/quick-commands.yaml` and removes
  it from `quick-commands.json`; moving it back does the reverse.
- Saving to the repository keeps the file's comments, other entries and their order; in a repository
  without `.zomfy/`, it creates the folder and the file.
- A broken `.zomfy/quick-commands.yaml` is not written; the repository button shows the error colour.
- The repository button is disabled in a No project pane and outside a git repository.

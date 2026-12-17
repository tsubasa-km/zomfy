---
type: Spec
title: Right-click a path in a chat for the file menu's path actions
description: A path a chat shows as clickable (a file link, a path in inline code, a file or folder chip, a changed file under a turn) opens the file tree's Copy Path, Copy Relative Path, Open with Default App and Reveal items on right-click, offering only what works on the path's host.
status: stable
x-zomfy-implementation: done
tags: [desktop, chat, explorer, links]
generated: { by: "claude-code/opus-5.5", at: "2026-12-15T00:00:00Z" }
---

# Why

A path an agent writes in a chat opens on click: in the editor, or selected in the file manager when it
lies outside the workspace. To copy it, or open it outside Zomfy, the person had to find the file again in
the file tree. The file tree's right-click menu already has those actions.

Asked by the person on 2026-12-15 as a small change.

# What it does

Right-clicking a clickable path in a chat (a reply, the person's own message, a turn's changed files, a
Next steps card) opens a menu with the file tree's own items, in its order:

| Item | Shows when | Does |
|---|---|---|
| Copy Path | always | copies the full path (the path as written when it cannot be made full) |
| Copy Relative Path | the path lies inside the chat's workspace | copies it relative to the chat's folder (the workspace root, or the folder below it the chat runs in) |
| Open with Default App | a file (not a folder), on this computer or WSL | hands it to the app the OS opens it with |
| Reveal in File Explorer (Finder, Open Containing Folder) | on this computer or WSL | shows it in the file manager, a file selected in its folder |

The clickable paths are: Markdown links to a path, a path in inline code, `@` file and folder chips, and
the changed files listed under a turn (Next steps cards draw their text with the same Markdown, so their
paths have the menu too; a tool row's own line expands on click and opens no path). The left click stays as it was. The menu takes the place of
the chat's own right-click menu (Find in Thread, Fork Thread) only over the path.

**Which host.** A path inside the chat's workspace, or inside another workspace of the same host (the
project's main checkout, a sibling worktree), belongs to that workspace's host. A full Windows path
outside every workspace belongs to this computer; a full POSIX path outside them to the chat's host,
unless that is this Windows computer itself. A path on an SSH host, or one whose host is unknown, offers
only Copy Path (and Copy Relative Path when it is inside the workspace), since no local app or file
manager reaches it. The file tree follows the same rule: on an SSH workspace it no longer offers Reveal,
which could only fail there.

**Same items.** The four items are one set of components shared with the file tree, so their labels,
icons and order are the same in both places. The file tree's keyboard shortcuts are shown only in the
file tree, where they work.

# Not in scope

- [Terminal links](terminal-links.md) (the terminal has its own menu) and the editor's Markdown preview.
- The file tree's other items (New File, Rename, Delete, Duplicate, Find in Folder): a chat's path is not
  a selection in a tree.

# Acceptance

- Tests: which items show for a path inside the workspace, inside another workspace, outside every
  workspace (Windows and POSIX), on WSL, on SSH, for a folder, and for a chat in a subfolder (the
  relative path is from the chat's folder).
- On screen, in a preview: right-clicking a file link, an inline-code path and a changed-file row opens
  the menu with the expected items; Copy Path and Copy Relative Path put the expected text on the
  clipboard; a left click still opens the file.

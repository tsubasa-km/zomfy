---
type: Spec
title: Copy external files into the Explorer
description: Drop files from another app into the sidebar or tool drawer Explorer for a local or WSL workspace.
status: stable
x-zomfy-implementation: done
tags: [desktop, explorer, wsl]
sources:
  - id: tauri-drop
    resource: https://v2.tauri.app/reference/javascript/api/namespacewebview/#dragdropevent
    title: Tauri webview drag and drop events
  - id: wsl-share
    resource: https://learn.microsoft.com/en-us/windows/wsl/filesystems
    title: Working across Windows and Linux file systems
generated: { by: "codex/gpt-6", at: "2026-12-02T01:11:33Z" }
---

The Explorer in the [right sidebar](pane-sidebars.md) and [tool drawer](drawer-edge-docking.md)
accepts one or more files dragged from another desktop app. This works in local workspaces and
in Windows-hosted WSL workspaces.

## Behavior

- Dropping on a folder row copies into that folder. Dropping on a file row copies into its parent.
  The header and empty areas copy into the workspace root. An outline marks the destination.
- Each file keeps its name and bytes. A same-name destination is kept and the Explorer reports the
  conflict. Other files in the batch still copy. Source files stay in place.
- The target folder opens after a successful copy, and the Explorer refreshes its listing and Git
  decorations. Any failures appear in the Explorer.
- The desktop shell handles the native file paths from Tauri and uses the distro's Windows share
  for WSL destinations.[^tauri-drop][^wsl-share]

## Scope

The operation handles files. Copying folders recursively and transferring to SSH or other remote
hosts are outside its scope. Zomfy's existing in-app drag gestures keep their current actions.

## Acceptance

- Drop files onto the sidebar and drawer in a local workspace. Check the root and nested folders,
  an empty Explorer, a multi-file drop with a binary file, and a batch with one duplicate name.
- Drop Windows files into a WSL workspace. Check the destination and file contents in that distro.
- Drag off the tree or cancel and confirm the outline clears. Check that the in-app file move and
  native drops into terminals and chat composers still route to their original targets.

[^tauri-drop]: Tauri provides file paths and physical pointer coordinates for native file drops.
[^wsl-share]: Windows exposes the Linux filesystem for each distro through a UNC share.

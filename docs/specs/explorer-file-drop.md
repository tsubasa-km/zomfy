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
generated: { by: "codex/gpt-6", at: "2026-12-02T05:22:47Z" }
---

The Explorer in the [right sidebar](pane-sidebars.md) and [tool drawer](drawer-edge-docking.md)
accepts one or more files dragged from another desktop app. This works in local workspaces and
in Windows-hosted WSL workspaces.

## Behavior

- Dropping on a folder row copies into that folder. Dropping on a file row copies into its parent.
  The header and empty areas copy into the workspace root. An outline marks the destination.
- Each file keeps its name and bytes, and source files stay in place. When the destination already
  has a file with the same name, the Explorer lists the affected names before copying any of the
  batch. **Overwrite** replaces those files and copies the rest of the batch. **Cancel Copy** and
  Escape dismiss the dialog and leave the batch unapplied.
- Only the conflicting files shown in the dialog can be replaced. Matching directories and links
  are reported as errors. Each replacement writes the new contents before publishing the file, so
  a failed copy leaves the previous file intact.
- The target folder opens after a successful copy, and the Explorer refreshes its listing and Git
  decorations. Any failures appear in the Explorer.
- The destination hint, overwrite dialog, and app-owned copy errors follow the window's language.
  File and folder names and operating-system error details are shown as received.
- The desktop shell handles the native file paths from Tauri and uses the distro's Windows share
  for WSL destinations.[^tauri-drop][^wsl-share]

## Scope

The operation handles files. Copying folders recursively and transferring to SSH or other remote
hosts are outside its scope. Zomfy's existing in-app drag gestures keep their current actions.

## Acceptance

- Drop files onto the sidebar and drawer in a local workspace. Check the root and nested folders,
  an empty Explorer, and a multi-file drop with a binary file.
- Drop a batch containing a new file and one or more files with matching names. Verify that nothing
  is written before the choice, that **Cancel Copy** and Escape leave the entire batch unapplied,
  and that **Overwrite** updates the matching files and copies the new file. Check both Explorer
  surfaces, including the default focus on **Cancel Copy**.
- Drop Windows files into a WSL workspace. Check added and overwritten file contents in that distro.
- In Japanese, check that the destination hint, single- and multi-file overwrite dialog, and a
  copy error read in Japanese. Switch to English and check the default wording.
- Drag off the tree or cancel and confirm the outline clears. Check that the in-app file move and
  native drops into terminals and chat composers still route to their original targets.

[^tauri-drop]: Tauri provides file paths and physical pointer coordinates for native file drops.
[^wsl-share]: Windows exposes the Linux filesystem for each distro through a UNC share.

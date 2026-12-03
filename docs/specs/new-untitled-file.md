---
type: Spec
title: A new untitled file from the "+" menu, saved where the person picks
description: The tab strip's "+" menu has File, which opens an untitled editor tab (Untitled-1, Untitled-2, …) at once; typing marks it dirty, Ctrl+S or Save asks where to save it in the tab's project folder on the tab's host and turns it into that file's ordinary tab; closing one with text asks Save, Don't Save or Cancel; its text survives a restart.
status: stable
x-zomfy-implementation: done
tags: [desktop, editor, tabs]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Problem

A scratch note, a snippet to paste into a chat, a file the person is about to create: in VS Code
that is File › New Text File, a tab that exists before it has a name. In Zomfy a file can only be
opened once it exists, so the person makes it in the Explorer first, then opens it.

# What it does

## Opening one

- The "+" menu of a tab strip ([new-tab-menu-and-pins](new-tab-menu-and-pins.md)) ends with
  **File** (a file-plus icon), after Terminal, Agent and Panel, so nothing that was there moves. It
  can be pinned like any item, and typing "file" or "new file" in the quick pick finds it.
- It opens an editor tab at once, in the pane the menu belongs to, in the workspace that pane works
  in (the one Terminal would use). The tab's name is **Untitled-N**: the smallest N from 1 not taken
  by another untitled tab that is open (`nextUntitledName`). The caret is in it, also after the
  menu hands focus back to its button.
- It is the ordinary file editor (`TextFileEditor`, Monaco), in plain text, UTF-8, the window's
  line ending; nothing about it says "untitled" besides its name.

## Unsaved

- Empty, it is clean: it closes without a question. With text, the tab shows the dirty dot of any
  edited file, and nothing else.
- Its text is kept in the window's storage as it is typed (as a chat draft is) and comes back with
  the tab after a restart; the editor tabs themselves are already restored with the window's layout.
  Text over 1 MB is not kept across a restart (the tab still holds it until then).

## Saving

- Ctrl+S (Cmd+S on a Mac), or the editor's Save, asks where to save it:
  - **On this computer, in the desktop app:** the system's Save dialog, opened in the tab's project
    folder with `Untitled-N.txt` as the name. A place outside that folder is refused with an error
    toast (`Save inside {folder}`): the daemon writes inside a workspace only.
  - **On WSL, SSH and other hosts, or in the browser preview:** Zomfy's own Save dialog, titled
    with the project folder, with one field holding the path inside it (`Untitled-N.txt` selected
    up to the dot), Cancel and Save. Folders in the path must already exist.
  - An existing file at the place asks to replace it (`Replace {name}?`).
- It is written through the same call as any save (`writeDocument`, UTF-8 without BOM). The tab
  then becomes that file's ordinary tab in place (same tab, same pane, same position): its name is
  the file's, the language follows the extension, and it watches the file on disk like any other.
  Its kept text is forgotten.
- A save that fails leaves the tab untitled and dirty, with the error under the editor as for any
  file.

## Closing

- Closing an untitled tab that has text asks, as VS Code does: **Save**, **Don't Save**, **Cancel**
  (a dialog titled `Save changes to Untitled-N?`). Save runs the save above and closes once it
  succeeds; Don't Save drops the text; Cancel leaves the tab. Closing several tabs asks once per
  untitled tab with text.
- Ctrl+Shift+T does not bring back a closed untitled tab.

# Where it lives

- `apps/desktop/src/lib/untitled-files.ts`: naming, the path the person typed, a picked path
  relative to the project folder, and the kept text.
- `EditorTab.untitled` (session-store): the tab's path is its name until it is saved.
- `TextFileEditor`: an untitled tab's model starts from its kept text and skips the disk.
- `UntitledSaveDialog` / `UntitledCloseDialog`: Zomfy's Save and close questions.

# Out of scope

- A language picker for an untitled tab (it is plain text until saved).
- Hot exit of edits to existing files (they are lost on restart, as today).

# Acceptance checks

- "+" › File opens Untitled-1; a second opens Untitled-2; closing Untitled-1 and opening another
  gives Untitled-1 again.
- Typing shows the dirty dot; Ctrl+S asks where, and the tab becomes `notes.md` with Markdown
  colouring, in the same place.
- Closing an untitled tab with text asks Save / Don't Save / Cancel; an empty one just closes.
- After a reload of the window, an untitled tab with text is back with its text.
- Unit tests cover the names, the typed path, the relative path, and the kept text.

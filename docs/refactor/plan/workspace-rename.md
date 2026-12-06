---
type: Research
title: "W0: the Workspace rename table, every name classified"
description: "Step W0 of the thread place plan: every identifier, file, wire method, agent tool, stored key and Tauri command that says workspace, classified as the folder record (renamed to Folder by thread-place), a split area, window or layout (renamed by the pane lane in V1) or an LSP/Orca word (kept), with its new name; the decisions it needs and the TP3 rule it sets up."
status: draft
tags: [refactoring, vocabulary, rename, codemod, plan]
generated: { by: "claude-code/opus-5.5", at: "2026-12-06T00:00:00Z" }
sources:
  - { id: plan, resource: "thread-place.md", title: "Plan: thread place, G2 (the Workspace rename)" }
  - { id: panes, resource: "project-panes.md", title: "Plan: project panes, V1 (pane-side names)" }
  - { id: decision, resource: "../../decisions/projects-open-as-panes.md", title: "Decision: projects open as panes, point 7 and follow-ups" }
---

# What this is

The table the rename codemod (W3) reads: `scripts/codemods/workspace-rename-table.json`, generated at
e3067a4b. Every name that says workspace (any case) in `packages/protocol`, `packages/daemon`,
`apps/desktop` (source and tests), `apps/relay`, `packages/relay-contract` and `apps/mobile` is classified:

| Meaning | What it is | Renamed by | Rows |
|---|---|---|---|
| **1** | the folder record (`Workspace`: a main checkout, worktree, scratch or plain folder) | thread-place, W1–W6, to **Folder** | 171 |
| **2** | a split area, window or layout | the pane lane, V1 | 51 |
| **3** | the LSP's or Orca's own word | kept | 13 |

The codemod renames **declarations** (ts-morph language-service rename), so every reference follows and
a name that only contains "workspace" elsewhere is untouched. A row with a `where` other than "all"
applies to the declarations in those files only. "Uses" counts the name's occurrences in all files, so a name split
across two rows shows its total on both. Meaning-1 names are renamed mechanically
(`workspace` → `folder`, `Workspace` → `Folder`, keeping case) unless a row says otherwise.

# Decisions needed

1. **`WorkspaceManager`** → `FolderManager`: it keeps projects too; FolderManager or ProjectStore
2. **`list_workspaces`** → `list_folders`: agent tool; lists projects and their folders (alias until W6)
3. **`create_workspace`** → `create_worktree`: agent tool; it makes a git worktree (old name kept as an alias until W6)
4. **`ZOMFY_WORKSPACE_NAME`** → `ZOMFY_FOLDER_NAME`: setup scripts read it; keep the old variable too, for good
5. **Tauri command `open_workspace_in`** (Rust, `apps/desktop/src-tauri`, 14 occurrences of workspace there) → `open_folder_in`, renamed with W3; the Rust side is outside the TypeScript codemod and is changed by hand in the same branch.

# Meaning 2: for the pane lane (V1)

Names V1 already plans keep its names; the others are the pane lane's to name. Rows marked "confirm"
under meaning 1 are folder-keyed window state next to the panes: proposed as meaning 1, the pane lane
says if any is really a pane's.

| Name | Uses | New name | Note |
|---|---|---|---|
| `workspaceId` (parameters that are a layout key: stores/tab-layout-store.ts, stores/layout-tree.ts, components/tab-layout/) | 2415 | (pane lane) | the layout key, not a folder |
| `workspace` (meaning 2 locals in pane files) | 1432 | (pane lane) | decided per file in V1 |
| `WorkspaceTab` | 63 | Tab | V1 (pane lane) |
| `WorkspaceLayout` (apps/desktop (stores, components)) | 30 | WindowLayout | the window's tab layout (V1) |
| `WorkspaceTabs` | 17 | PaneArea | V1 (pane lane) |
| `closeWorkspaceTabs` | 17 | (pane lane) | pane lane decides in V1 |
| `layoutWorkspaceId` | 14 | (pane lane) | pane lane decides in V1 |
| `syncWorkspaceFocus` | 12 | (pane lane) | pane lane decides in V1 |
| `tabWorkspaceId` | 11 | (pane lane) | pane lane decides in V1 |
| `WINDOW_WORKSPACE_ID` | 11 | (pane lane) | pane lane decides in V1 |
| `useWorkspaceTabs` | 10 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceTriggerMenu` | 8 | (pane lane) | pane lane decides in V1 |
| `useWorkspacePanels` | 8 | (pane lane) | pane lane decides in V1 |
| `WorkspacePanelView` | 7 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceTriggerLocation` | 6 | (pane lane) | pane lane decides in V1 |
| `workspaceOfTab` | 6 | (pane lane) | pane lane decides in V1 |
| `focusedWorkspaceId` | 6 | (pane lane) | pane lane decides in V1 |
| `useFloatingWorkspaceTrigger` | 5 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspace` | 4 | FloatingPane | V1 (pane lane) |
| `FloatingWorkspaceToggleButton` | 4 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceWindowControls` | 4 | (pane lane) | pane lane decides in V1 |
| `WorkspacePanel` | 4 | (pane lane) | pane lane decides in V1 |
| `workspaceWindowTitle` | 4 | (pane lane) | pane lane decides in V1 |
| `stepWorkspace` | 4 | (pane lane) | pane lane decides in V1 |
| `workspaceOfKnownTab` | 3 | (pane lane) | pane lane decides in V1 |
| `WorkspaceMain` | 3 | (pane lane) | pane lane decides in V1 |
| `installWorkspaceWindows` | 3 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceResizeHandles` | 3 | (pane lane) | pane lane decides in V1 |
| `usePaneSidebarWorkspaceId` | 3 | (pane lane) | pane lane decides in V1 |
| `sidebarWorkspace` | 3 | (pane lane) | pane lane decides in V1 |
| `useWorkspacePanel` | 3 | (pane lane) | pane lane decides in V1 |
| `reconcileWorkspacePanes` | 3 | (pane lane) | pane lane decides in V1 |
| `selectWorkspaceByIndex` | 3 | (pane lane) | pane lane decides in V1 |
| `visibleWorkspaceIds` | 3 | (pane lane) | pane lane decides in V1 |
| `paneSidebarWorkspaceId` | 3 | (pane lane) | pane lane decides in V1 |
| `fromWorkspaceId` | 3 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspacePanel` | 2 | (pane lane) | pane lane decides in V1 |
| `WorkspacePane` | 2 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspacePane` | 2 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceSection` | 2 | (pane lane) | pane lane decides in V1 |
| `FloatingWorkspaceSegment` | 2 | (pane lane) | pane lane decides in V1 |
| `ownSidebarWorkspace` | 2 | (pane lane) | pane lane decides in V1 |
| `paneWorkspaceId` | 2 | (pane lane) | pane lane decides in V1 |
| `WorkspaceWindow` | 2 | PaneWindow | V1 (pane lane) |
| `PoppedOutWorkspace` | 2 | (pane lane) | pane lane decides in V1 |
| `WorkspaceColumns` | 2 | (pane lane) | pane lane decides in V1 |
| `floatingWorkspaceEnabled` | 2 | (pane lane) | pane lane decides in V1 |
| `floatingWorkspaceTriggerLocation` | 2 | (pane lane) | pane lane decides in V1 |
| `workspaceColumn` | 1 | (pane lane) | pane lane decides in V1 |
| `canPopOutWorkspace` | 1 | (pane lane) | pane lane decides in V1 |
| `popOutWorkspace` | 1 | (pane lane) | pane lane decides in V1 |

# Meaning 3: kept

| Name | Uses | Why |
|---|---|---|
| `LspWorkspaceEdit` | 12 | LSP type |
| `workspaceEditSteps` | 7 | LSP edit |
| `applyWorkspaceEditAndReport` | 5 | LSP edit |
| `WorkspaceEditStep` | 4 | LSP edit |
| `WorkspaceEditOutcome` | 4 | LSP edit |
| `WorkspaceEditApplier` | 3 | LSP edit |
| `setWorkspaceEditApplier` | 3 | LSP edit |
| `workspaceFolders` | 2 | LSP initialize param |
| `applyWorkspaceEdit` | 2 | LSP edit |
| `workspaceEdit` | 1 | LSP capability |
| `workspaceFolder` | 1 | LSP server config |
| `WorkspaceEdit` | 1 | LSP type |
| `ORCA_WORKSPACE_NAME` | 1 | Orca's setup-script variable |

# Meaning 1: the folder record → Folder

Names with a note (a decision, a non-mechanical name, or a pane-lane confirmation) first, then the
mechanical ones, most used first.

| Name | Uses | Where used | New name | Note |
|---|---|---|---|---|
| `WorkspaceManager` | 47 | daemon 47 | `FolderManager` | decide (above): it keeps projects too; FolderManager or ProjectStore |
| `selectWorkspace` | 46 | desktop 46 | `selectFolder` | pane lane confirms: folder-keyed window state |
| `activeSessionByWorkspace` | 41 | desktop 41 | `activeSessionByFolder` | pane lane confirms: folder-keyed window state |
| `activeWorkspaceId` | 40 | desktop 40 | `activeFolderId` | pane lane confirms: folder-keyed window state |
| `WorkspaceLayout` (packages/protocol, packages/daemon) | 30 | desktop 21, daemon 7, protocol 2 | `FolderLayout` | a folder's repositories |
| `defaultTerminalWorkspace` | 11 | desktop 11 | `defaultTerminalFolder` | pane lane confirms: folder-keyed window state |
| `workspaceForFolder` | 10 | daemon 10 | `folderAtPath` | the mechanical name would repeat itself |
| `setActiveWorkspace` | 3 | desktop 3 | `setActiveFolder` | pane lane confirms: folder-keyed window state |
| `showWorkspace` | 3 | desktop 3 | `showFolder` | pane lane confirms: folder-keyed window state |
| `useWorkspacePlace` | 3 | desktop 3 | `useFolderPlace` | pane lane confirms: folder-keyed window state |
| `WorkspaceNode` | 3 | mobile 3 | `FolderNode` | mobile app |
| `list_workspaces` | 2 | protocol 1, desktop 1 | `list_folders` | decide (above): agent tool; lists projects and their folders (alias until W6) |
| `create_workspace` | 2 | protocol 1, daemon 1 | `create_worktree` | decide (above): agent tool; it makes a git worktree (old name kept as an alias until W6) |
| `activeWorkspace` | 2 | desktop 2 | `activeFolder` | pane lane confirms: folder-keyed window state |
| `TerminalPlaceWorkspace` | 2 | desktop 2 | `TerminalPlaceFolder` | pane lane confirms: folder-keyed window state |
| `currentWorkspaceId` | 2 | desktop 2 | `currentFolderId` | pane lane confirms: folder-keyed window state |
| `activeTabByWorkspace` | 2 | desktop 2 | `activeTabByFolder` | pane lane confirms: folder-keyed window state |
| `ZOMFY_WORKSPACE_NAME` | 1 | daemon 1 | `ZOMFY_FOLDER_NAME` | decide (above): setup scripts read it; keep the old variable too, for good |
| `workspaceId` (everywhere else) | 2415 | desktop 1783, daemon 561, protocol 64, mobile 7 | `folderId` |  |
| `workspace` (everywhere else (locals, params, fields)) | 1432 | desktop 705, daemon 661, protocol 57, mobile 7, relay 1, relay-contract 1 | `folder` |  |
| `workspaces` | 521 | daemon 342, desktop 157, mobile 16, protocol 6 | `folders` |  |
| `allWorkspaces` | 192 | desktop 192 | `allFolders` |  |
| `Workspace` | 180 | daemon 113, desktop 48, protocol 13, mobile 6 | `Folder` |  |
| `workspaceRoot` | 69 | daemon 69 | `folderRoot` |  |
| `workspacePath` | 58 | daemon 32, desktop 26 | `folderPath` |  |
| `floatingWorkspaceId` | 48 | desktop 39, mobile 6, daemon 2, protocol 1 | `floatingFolderId` |  |
| `requireWorkspace` | 42 | daemon 42 | `requireFolder` |  |
| `findWorkspace` | 38 | desktop 38 | `findFolder` |  |
| `WORKSPACE_METHODS` | 33 | protocol 33 | `FOLDER_METHODS` |  |
| `workspaceLabel` | 31 | desktop 28, mobile 3 | `folderLabel` |  |
| `removeWorkspace` | 29 | daemon 29 | `removeFolder` |  |
| `homeWorkspaceId` | 24 | daemon 15, desktop 6, protocol 2, mobile 1 | `homeFolderId` |  |
| `createWorkspace` | 24 | daemon 24 | `createFolder` |  |
| `sanitizeWorkspaceName` | 24 | daemon 23, desktop 1 | `sanitizeFolderName` |  |
| `projectWorkspaces` | 23 | daemon 21, desktop 2 | `projectFolders` |  |
| `workspaceStatus` | 22 | desktop 22 | `folderStatus` |  |
| `openWorkspaceIn` | 22 | desktop 22 | `openFolderIn` |  |
| `parentWorkspaceId` | 19 | daemon 14, desktop 3, protocol 2 | `parentFolderId` |  |
| `HostedWorkspace` | 17 | desktop 17 | `HostedFolder` |  |
| `workspaceHost` | 16 | desktop 16 | `folderHost` |  |
| `WorkspaceSummary` | 15 | desktop 9, daemon 4, protocol 2 | `FolderSummary` |  |
| `updateWorkspace` | 15 | desktop 12, daemon 3 | `updateFolder` |  |
| `defaultWorkspace` | 14 | desktop 14 | `defaultFolder` |  |
| `workspaceRelativePath` | 14 | desktop 14 | `folderRelativePath` |  |
| `inWorkspace` | 14 | desktop 14 | `inFolder` |  |
| `byWorkspace` | 13 | desktop 13 | `byFolder` |  |
| `WorkspaceSize` | 12 | daemon 6, protocol 3, desktop 3 | `FolderSize` |  |
| `filesWorkspaceId` | 12 | desktop 12 | `filesFolderId` |  |
| `owningWorkspace` | 11 | daemon 11 | `owningFolder` |  |
| `workspaceProject` | 11 | desktop 11 | `folderProject` |  |
| `Workspaces` | 10 | desktop 6, daemon 2, protocol 1, mobile 1 | `Folders` |  |
| `workspaceIds` | 10 | daemon 5, desktop 3, protocol 2 | `folderIds` |  |
| `workspaceSummary` | 10 | daemon 10 | `folderSummary` |  |
| `containingWorkspace` | 10 | desktop 10 | `containingFolder` |  |
| `FLOATING_WORKSPACE_ID` | 9 | daemon 9 | `FLOATING_FOLDER_ID` |  |
| `workspaceName` | 9 | desktop 9 | `folderName` |  |
| `WorkspaceRepo` | 8 | daemon 6, protocol 2 | `FolderRepo` |  |
| `WorkspaceStatusId` | 8 | desktop 6, protocol 2 | `FolderStatusId` |  |
| `WorkspacePatch` | 8 | daemon 3, desktop 3, protocol 2 | `FolderPatch` |  |
| `WorkspaceInspection` | 8 | daemon 4, protocol 2, desktop 2 | `FolderInspection` |  |
| `WorkspaceStatusIcon` | 8 | desktop 8 | `FolderStatusIcon` |  |
| `openNewWorkspace` | 8 | desktop 8 | `openNewFolder` |  |
| `CreateWorkspaceParams` | 7 | daemon 5, protocol 2 | `CreateFolderParams` |  |
| `workspaceCreate` | 7 | desktop 4, protocol 2, daemon 1 | `folderCreate` |  |
| `WorkspaceSizes` | 7 | daemon 7 | `FolderSizes` |  |
| `setStartWorkspace` | 7 | desktop 7 | `setStartFolder` |  |
| `WORKSPACE_STATUSES` | 6 | desktop 4, protocol 2 | `FOLDER_STATUSES` |  |
| `RemoveWorkspaceParams` | 6 | daemon 4, protocol 2 | `RemoveFolderParams` |  |
| `inspectWorkspace` | 6 | daemon 6 | `inspectFolder` |  |
| `closeWorkspace` | 6 | daemon 6 | `closeFolder` |  |
| `restoreFreedWorkspace` | 6 | daemon 6 | `restoreFreedFolder` |  |
| `addWorkspace` | 6 | daemon 6 | `addFolder` |  |
| `catalogWorkspaceId` | 6 | desktop 6 | `catalogFolderId` |  |
| `useWorkspaceReview` | 6 | desktop 6 | `useFolderReview` |  |
| `NewWorkspaceDialog` | 6 | desktop 6 | `NewFolderDialog` |  |
| `NewWorkspaceRequest` | 6 | desktop 6 | `NewFolderRequest` |  |
| `hostedWorkspaces` | 6 | desktop 6 | `hostedFolders` |  |
| `workspaceOf` | 6 | desktop 6 | `folderOf` |  |
| `workspaceRemove` | 5 | protocol 2, desktop 2, daemon 1 | `folderRemove` |  |
| `workspaceUpdate` | 5 | protocol 2, desktop 2, daemon 1 | `folderUpdate` |  |
| `assertWorkspacePaths` | 5 | daemon 5 | `assertFolderPaths` |  |
| `readWorkspaceFileRevision` | 5 | daemon 5 | `readFolderFileRevision` |  |
| `readWorkspaceFile` | 5 | daemon 5 | `readFolderFile` |  |
| `writeWorkspaceFile` | 5 | daemon 5 | `writeFolderFile` |  |
| `floatingWorkspace` | 5 | daemon 3, desktop 2 | `floatingFolder` |  |
| `worktreeWorkspace` | 5 | daemon 5 | `worktreeFolder` |  |
| `workspacesOnly` | 5 | desktop 5 | `foldersOnly` |  |
| `chatWorkspace` | 5 | desktop 5 | `chatFolder` |  |
| `useWorkspaceProblems` | 5 | desktop 5 | `useFolderProblems` |  |
| `suggestWorkspaceName` | 5 | desktop 5 | `suggestFolderName` |  |
| `useWorkspaceHost` | 5 | desktop 5 | `useFolderHost` |  |
| `TerminalWorkspaceDialogs` | 5 | desktop 5 | `TerminalFolderDialogs` |  |
| `openNewWorkspaceDialog` | 5 | desktop 5 | `openNewFolderDialog` |  |
| `WorkspaceReviewEntry` | 5 | desktop 5 | `FolderReviewEntry` |  |
| `CreateWorkspaceResult` | 4 | protocol 2, desktop 2 | `CreateFolderResult` |  |
| `workspacesReorder` | 4 | protocol 2, daemon 1, desktop 1 | `foldersReorder` |  |
| `workspaceSummaries` | 4 | protocol 2, daemon 1, desktop 1 | `folderSummaries` |  |
| `workspaceInspect` | 4 | protocol 2, daemon 1, desktop 1 | `folderInspect` |  |
| `workspaceCreateScratch` | 4 | protocol 2, daemon 1, desktop 1 | `folderCreateScratch` |  |
| `workspaceSizes` | 4 | protocol 2, daemon 1, desktop 1 | `folderSizes` |  |
| `workspaceFreeSpace` | 4 | protocol 2, daemon 1, desktop 1 | `folderFreeSpace` |  |
| `knownWorkspaces` | 4 | daemon 4 | `knownFolders` |  |
| `scanWorkspacePorts` | 4 | daemon 4 | `scanFolderPorts` |  |
| `workspaceAt` | 4 | daemon 4 | `folderAt` |  |
| `WORKSPACE_ROOT` | 4 | daemon 4 | `FOLDER_ROOT` |  |
| `mainWorkspace` | 4 | daemon 4 | `mainFolder` |  |
| `WorkspaceBoard` | 4 | desktop 4 | `FolderBoard` |  |
| `startWorkspaceId` | 4 | desktop 4 | `startFolderId` |  |
| `workflowHomeOfWorkspace` | 4 | desktop 4 | `workflowHomeOfFolder` |  |
| `workspaceById` | 4 | desktop 4 | `folderById` |  |
| `DeleteWorkspaceDialog` | 4 | desktop 4 | `DeleteFolderDialog` |  |
| `newWorkspace` | 4 | desktop 4 | `newFolder` |  |
| `LINK_WORKSPACE_ATTR` | 4 | desktop 4 | `LINK_FOLDER_ATTR` |  |
| `hostOfWorkspace` | 4 | desktop 4 | `hostOfFolder` |  |
| `WorkspaceRequests` | 3 | protocol 3 | `FolderRequests` |  |
| `searchWorkspace` | 3 | daemon 3 | `searchFolder` |  |
| `readWorkspaceFileBinary` | 3 | daemon 3 | `readFolderFileBinary` |  |
| `statWorkspaceFile` | 3 | daemon 3 | `statFolderFile` |  |
| `replaceInWorkspace` | 3 | daemon 3 | `replaceInFolder` |  |
| `killWorkspacePort` | 3 | daemon 3 | `killFolderPort` |  |
| `listWorkspaceFiles` | 3 | daemon 3 | `listFolderFiles` |  |
| `registerWorkspaceHandlers` | 3 | daemon 3 | `registerFolderHandlers` |  |
| `showNewWorkspace` | 3 | desktop 3 | `showNewFolder` |  |
| `WorkspacePicker` | 3 | desktop 3 | `FolderPicker` |  |
| `branchesByWorkspace` | 3 | desktop 3 | `branchesByFolder` |  |
| `everyWorkspace` | 3 | desktop 3 | `everyFolder` |  |
| `terminalWorkspaces` | 3 | desktop 3 | `terminalFolders` |  |
| `ParentWorkspaceField` | 3 | desktop 3 | `ParentFolderField` |  |
| `workItemWorkspaceName` | 3 | desktop 3 | `workItemFolderName` |  |
| `useWorkspaceSummaries` | 3 | desktop 3 | `useFolderSummaries` |  |
| `WorkspaceMenuItems` | 3 | desktop 3 | `FolderMenuItems` |  |
| `WorkspaceCard` | 3 | desktop 3 | `FolderCard` |  |
| `UpdateWorkspaceDialog` | 3 | desktop 3 | `UpdateFolderDialog` |  |
| `useNewWorkspaceRequest` | 3 | desktop 3 | `useNewFolderRequest` |  |
| `workspaceFiles` | 3 | desktop 3 | `folderFiles` |  |
| `fileWorkspaceId` | 3 | desktop 3 | `fileFolderId` |  |
| `draggedWorkspace` | 3 | desktop 3 | `draggedFolder` |  |
| `workspaceLists` | 3 | desktop 3 | `folderLists` |  |
| `workspaceFileOf` | 3 | desktop 3 | `folderFileOf` |  |
| `listWorkspaces` | 3 | desktop 3 | `listFolders` |  |
| `WorkspaceRepoMode` | 2 | protocol 2 | `FolderRepoMode` |  |
| `onWorkspaces` | 2 | daemon 2 | `onFolders` |  |
| `BotWorkspaces` | 2 | daemon 2 | `BotFolders` |  |
| `createScratchWorkspace` | 2 | daemon 2 | `createScratchFolder` |  |
| `reorderWorkspaces` | 2 | daemon 2 | `reorderFolders` |  |
| `workspaceBinDirs` | 2 | daemon 2 | `folderBinDirs` |  |
| `runWorkspace` | 2 | daemon 2 | `runFolder` |  |
| `stepWorkspaces` | 2 | daemon 2 | `stepFolders` |  |
| `createLayoutWorkspace` | 2 | daemon 2 | `createLayoutFolder` |  |
| `sessionWorkspaceId` | 2 | daemon 2 | `sessionFolderId` |  |
| `needsWorkspace` | 2 | desktop 2 | `needsFolder` |  |
| `workspaceRelative` | 2 | desktop 2 | `folderRelative` |  |
| `hostWorkspaces` | 2 | desktop 2 | `hostFolders` |  |
| `workspaceNames` | 2 | desktop 2 | `folderNames` |  |
| `workspaceCount` | 2 | desktop 2 | `folderCount` |  |
| `WorkspaceDropHandlers` | 2 | desktop 2 | `FolderDropHandlers` |  |
| `markWorkspaceRead` | 2 | desktop 2 | `markFolderRead` |  |
| `sleepWorkspace` | 2 | desktop 2 | `sleepFolder` |  |
| `UNLISTED_WORKSPACE_WAIT_MS` | 2 | desktop 2 | `UNLISTED_FOLDER_WAIT_MS` |  |
| `openOutsideWorkspace` | 2 | desktop 2 | `openOutsideFolder` |  |
| `WorkspaceRef` | 2 | desktop 2 | `FolderRef` |  |
| `startWorkspace` | 2 | desktop 2 | `startFolder` |  |
| `hostWorkspaceIds` | 2 | desktop 2 | `hostFolderIds` |  |
| `NewWorkspaceComposerModal` | 1 | desktop 1 | `NewFolderComposerModal` |  |
| `WorkspaceKanbanSearchField` | 1 | desktop 1 | `FolderKanbanSearchField` |  |
| `WorkspaceKanbanDrawer` | 1 | desktop 1 | `FolderKanbanDrawer` |  |
| `WorkspaceCardBadges` | 1 | desktop 1 | `FolderCardBadges` |  |
| `WorkspaceOptionsMenu` | 1 | desktop 1 | `FolderOptionsMenu` |  |
| `WorkspaceMenu` | 1 | desktop 1 | `FolderMenu` |  |
| `workspaceHostId` | 1 | desktop 1 | `folderHostId` |  |
| `harnessWorkspaces` | 1 | desktop 1 | `harnessFolders` |  |

# Files named workspace

Moved with `git mv` by the codemod (the ratchet follows renames).

| File | Meaning | New name | Note |
|---|---|---|---|
| `apps/desktop/src/app/workspace-start.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/FloatingWorkspace.tsx` | 2 | `FloatingPane.tsx` | V1 |
| `apps/desktop/src/components/WorkspaceColumns.tsx` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/WorkspaceTabs.tsx` | 2 | `PaneArea.tsx` | V1 |
| `apps/desktop/src/components/WorkspaceWindow.tsx` | 2 | `PaneWindow.tsx` | V1 |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceResizeHandles.tsx` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceToggleButton.tsx` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceTriggerMenu.tsx` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceWindowControls.tsx` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/floating-workspace-panel-bounds.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/floating-workspace-trigger-position.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/floating-workspace/use-floating-workspace-trigger.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/components/sidebar/NewWorkspaceDialog.tsx` | 1 | `NewFolderDialog.tsx` |  |
| `apps/desktop/src/components/sidebar/WorkspaceBoard.tsx` | 1 | `FolderBoard.tsx` |  |
| `apps/desktop/src/components/sidebar/WorkspaceCard.tsx` | 1 | `FolderCard.tsx` |  |
| `apps/desktop/src/components/sidebar/WorkspaceCardBadges.tsx` | 1 | `FolderCardBadges.tsx` |  |
| `apps/desktop/src/components/sidebar/WorkspaceMenu.tsx` | 1 | `FolderMenu.tsx` |  |
| `apps/desktop/src/components/sidebar/WorkspaceStatusIcon.tsx` | 1 | `FolderStatusIcon.tsx` |  |
| `apps/desktop/src/components/sidebar/new-workspace-fields.tsx` | 1 | `new-folder-fields.tsx` |  |
| `apps/desktop/src/components/sidebar/use-workspace-summaries.ts` | 1 | `use-folder-summaries.ts` |  |
| `apps/desktop/src/components/sidebar/workspace-size.ts` | 1 | `folder-size.ts` |  |
| `apps/desktop/src/components/sidebar/workspace-status-icons.tsx` | 1 | `folder-status-icons.tsx` |  |
| `apps/desktop/src/components/sidebar/workspace-visibility.ts` | 1 | `folder-visibility.ts` |  |
| `apps/desktop/src/components/tab-layout/workspace-file-index.ts` | 1 | `folder-file-index.ts` |  |
| `apps/desktop/src/components/tab-layout/workspace-panels.tsx` | 2 | `project-panels.tsx` | V1 |
| `apps/desktop/src/components/tab-layout/workspace-tab-model.ts` | 2 | `tab-model.ts` | V1 |
| `apps/desktop/src/components/terminal/TerminalWorkspaceDialogs.tsx` | 1 | `TerminalFolderDialogs.tsx` |  |
| `apps/desktop/src/components/workspace-dialogs.tsx` | 1 | `folder-dialogs.tsx` |  |
| `apps/desktop/src/lib/lsp/lsp-workspace-edit.ts` | 3 | `lsp-workspace-edit.ts` | LSP |
| `apps/desktop/src/lib/workspace-name-suggestion.ts` | 1 | `folder-name-suggestion.ts` |  |
| `apps/desktop/src/lib/workspace-navigation.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/src/lib/workspace-window.ts` | 2 | `windows.ts` | V1 |
| `apps/desktop/tests/panes-as-workspaces.test.ts` | 2 | `(pane lane)` | pane lane decides |
| `apps/desktop/tests/workspace-status.test.ts` | 1 | `folder-status.test.ts` |  |
| `packages/daemon/src/handlers/workspace-handlers.ts` | 1 | `folder-handlers.ts` |  |
| `packages/daemon/src/workspace-file-bytes.ts` | 1 | `folder-file-bytes.ts` |  |
| `packages/daemon/src/workspace-file-lines.ts` | 1 | `folder-file-lines.ts` |  |
| `packages/daemon/src/workspace-file-list.ts` | 1 | `folder-file-list.ts` |  |
| `packages/daemon/src/workspace-file-ops.ts` | 1 | `folder-file-ops.ts` |  |
| `packages/daemon/src/workspace-files.ts` | 1 | `folder-files.ts` |  |
| `packages/daemon/src/workspace-git-summary.ts` | 1 | `folder-git-summary.ts` |  |
| `packages/daemon/src/workspace-manager.ts` | 1 | `folder-manager.ts` |  |
| `packages/daemon/src/workspace-ports.ts` | 1 | `folder-ports.ts` |  |
| `packages/daemon/src/workspace-remove.test.ts` | 1 | `folder-remove.test.ts` |  |
| `packages/daemon/src/workspace-replace.ts` | 1 | `folder-replace.ts` |  |
| `packages/daemon/src/workspace-search.ts` | 1 | `folder-search.ts` |  |
| `packages/daemon/src/workspace-sizes.ts` | 1 | `folder-sizes.ts` |  |
| `packages/daemon/src/workspace-text-files.test.ts` | 1 | `folder-text-files.test.ts` |  |
| `packages/daemon/src/workspace-text-files.ts` | 1 | `folder-text-files.ts` |  |
| `packages/protocol/src/workspaces.ts` | 1 | `folders.ts` |  |

# On the wire, agent tools, stored data

| Kind | Old | New | Step |
|---|---|---|---|
| method | `_harness/workspaces/cleanupLastRun` | `_harness/folders/cleanupLastRun` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/cleanupList` | `_harness/folders/cleanupList` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/create` | `_harness/folders/create` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/createScratch` | `_harness/folders/createScratch` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/freeSpace` | `_harness/folders/freeSpace` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/inspect` | `_harness/folders/inspect` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/leftoverRemove` | `_harness/folders/leftoverRemove` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/remove` | `_harness/folders/remove` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/reorder` | `_harness/folders/reorder` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/sizes` | `_harness/folders/sizes` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/summaries` | `_harness/folders/summaries` | W1 (both answered), W6 (old dropped) |
| method | `_harness/workspaces/update` | `_harness/folders/update` | W1 (both answered), W6 (old dropped) |
| agent tool | `create_workspace` | `create_worktree` | W1 (alias), W6 |
| agent tool | `list_workspaces` | `list_folders` | W1 (alias), W6 |
| stored | `state.json: workspaces` | `folders` | W5 |
| stored | `sessions/index.json: workspaceId` | `folderId` | W5 |
| stored | `zomfy.floating-workspace.panel-bounds.v1` | `(pane lane)` | V1 |
| stored | `zomfy.floating-workspace.trigger-position.v1` | `(pane lane)` | V1 |

Wire fields (`workspaceId` 64 declarations in the protocol, `workspaces`, `parentWorkspaceId`,
`homeWorkspaceId`, `floatingWorkspaceId`, `workspaceIds`) follow their identifier rows; in W1 the daemon
sends the new field beside the old.

# Translations

148 lines in `apps/desktop/src/i18n/ja/` (shell 81, pages 43, chat 15, 9 elsewhere) and 101 English
keys say workspace. They are classified with W4, string by string, as meaning 1 (reworded here) or 2
(the pane lane's), not in this table: a string is not a declaration.

# TP3

After this table is agreed: rule `TP3-retired-workspace-names` counts, per file, occurrences of the
meaning-1 names in this table (outside meaning-3 rows and the meaning-2 `where` scopes) in the folders
above; its first baseline is the count on the day it lands (about 6,100 occurrences today), recorded
through `approvals.json` under the projects-open-as-panes decision, and goes down with W3 to 0 at W6.

---
type: Research
title: "W0: the Workspace rename table, every name classified"
description: "Step W0 of the thread place plan: every identifier, file, wire method, agent tool, stored key and Tauri command that says workspace, classified as the folder record (renamed to Folder by thread-place), a split area, window or layout (renamed by the pane lane in V1) or an LSP/Orca word (kept), with its new name; the decisions it needs and the TP3 rule it sets up."
status: stable
x-zomfy-implementation: done
tags: [refactoring, vocabulary, rename, codemod, plan]
generated: { by: "claude-code/opus-5.5", at: "2026-12-06T00:00:00Z" }
sources:
  - { id: plan, resource: "thread-place.md", title: "Plan: thread place, G2 (the Workspace rename)" }
  - { id: panes, resource: "project-panes.md", title: "Plan: project panes, V1 (pane-side names)" }
  - { id: decision, resource: "../../decisions/projects-open-as-panes.md", title: "Decision: projects open as panes, point 7 and follow-ups" }
---

**Done (2026-12-07).** Every row is carried out: the meaning-1 names by thread-place R1a–R1d, R2 and
R3 (the daemon's `workspace-manager.ts` became `project-registry.ts`, after its class), the
meaning-2 names by the pane lane (V1a–V1c), the strings by R4; the meaning-3 words stay, and TP3 leaves
the LSP's capability keys (decided 2026-12-06). TP3 is at 0 and runs at `error`, so a retired name can
no longer come back. The table stays as the record of what each name became.

# What this is

The table the rename codemods (R1–R3) read: `scripts/codemods/workspace-rename-table.json`, generated at
53461198 (after the pane lane's A4 and W5) and reviewed by the pane lane on 2026-12-06. Every name that says workspace (any case) in `packages/protocol`, `packages/daemon`,
`apps/desktop` (source and tests), `apps/relay`, `packages/relay-contract` and `apps/mobile` is classified:

| Meaning | What it is | Renamed by | Rows |
|---|---|---|---|
| **1** | the folder record (`Workspace`: a main checkout, worktree, scratch or plain folder) | thread-place, R1–R4, to **Folder** | 180 |
| **2** | a split area, window or layout | the pane lane, V1 | 33 |
| **3** | the LSP's or Orca's own word | kept | 13 |
| excluded | gone since A4/W5 but still named somewhere, or a stored JSON key | nobody | 2 |

The codemod renames **declarations** (ts-morph language-service rename), so every reference follows and
a name that only contains "workspace" elsewhere is untouched. A row with a `where` other than "all"
applies to the declarations in those files only. "Uses" counts the name's occurrences in all files, so a name split
across two rows shows its total on both. Meaning-1 names are renamed mechanically
(`workspace` → `folder`, `Workspace` → `Folder`, keeping case) unless a row says otherwise.

# Decided (2026-12-06)

- **`WorkspaceManager`** → `ProjectRegistry`: it keeps projects and their folders
- **`list_workspaces`** → `list_projects`: agent tool; lists projects and their folders; no alias
- **`create_workspace`** → `create_worktree`: agent tool; it makes a git worktree; no alias
- **`ZOMFY_WORKSPACE_NAME`** → `ZOMFY_FOLDER_NAME`: setup-script variable, replaced; the old one is not kept
- **Tauri command `open_workspace_in`** (Rust, `apps/desktop/src-tauri`) → `open_folder_in`, by hand in R3 (outside the TypeScript codemod).

**No backward compatibility.** No old name is kept as an alias (agent tools, protocol methods and
fields, setup-script variables), the wire never accepts old and new names at once, and nothing falls
back for an older peer: the desktop installs its own daemon build on every host, and every release
updates the relay and the phone app with the app ([releasing](../../specs/release.md)). The relay and
the phone app are renamed in the same step as the protocol. Stored data is
migrated once at load. Steps: [thread-place plan](thread-place.md), "Codemod and order".

# Question

- **`ORCA_WORKSPACE_NAME`**: the variable Orca's setup scripts read, set for Orca compatibility (not
  backward compatibility). Kept as it is unless decided otherwise.

# Meaning 2: for the pane lane (V1)

Named by the pane lane. The R3 codemod skips these rows; V1 renames them after R3 (the project panes
plan's G gate). A stored field keeps its stored name: only the identifier changes, or V1 migrates it.

| Name | Uses | New name | Note |
|---|---|---|---|
| `workspaceId` (where it is a layout key: stores/tab-layout-store.ts, stores/layout-tree.ts, components/tab-layout/) | 2318 | layoutKey | V1 (pane lane) |
| `WorkspaceTab` | 63 | Tab | V1 (pane lane) |
| `activeSessionByWorkspace` | 41 | frontTabByKey | V1 (pane lane); keys are folder ids and window layout keys since W4; the stored 'zomfy.layout.v1' field keeps its name |
| `WorkspaceLayout` (apps/desktop (stores, components)) | 30 | WindowLayout | the window's tab layout (V1) |
| `closeWorkspaceTabs` | 17 | closeTabs | V1 (pane lane) |
| `WorkspaceTabs` | 16 | PaneArea | V1 (pane lane) |
| `layoutWorkspaceId` | 14 | layoutKey | V1 (pane lane) |
| `syncWorkspaceFocus` | 12 | syncFrontTab | V1 (pane lane) |
| `useWorkspaceTabs` | 10 | useTabs | V1 (pane lane) |
| `FloatingWorkspaceTriggerMenu` | 8 | FloatingPaneTriggerMenu | V1 (pane lane) |
| `useWorkspacePanels` | 8 | useProjectPanels | V1 (pane lane) |
| `WorkspacePanelView` | 7 | ProjectPanelView | V1 (pane lane) |
| `FloatingWorkspaceTriggerLocation` | 6 | FloatingPaneTriggerLocation | V1 (pane lane) |
| `useFloatingWorkspaceTrigger` | 5 | useFloatingPaneTrigger | V1 (pane lane) |
| `FloatingWorkspace` | 4 | FloatingPane | V1 (pane lane) |
| `FloatingWorkspaceToggleButton` | 4 | FloatingPaneToggleButton | V1 (pane lane) |
| `FloatingWorkspaceWindowControls` | 4 | FloatingPaneWindowControls | V1 (pane lane) |
| `WorkspacePanel` | 4 | ProjectPanel | V1 (pane lane) |
| `WorkspaceMain` | 3 | MainArea | V1 (pane lane) |
| `installWorkspaceWindows` | 3 | installPaneWindows | V1 (pane lane) |
| `FloatingWorkspaceResizeHandles` | 3 | FloatingPaneResizeHandles | V1 (pane lane) |
| `useWorkspacePanel` | 3 | useProjectPanel | V1 (pane lane) |
| `reconcileWorkspacePanes` | 3 | reconcileTerminalPanes | V1 (pane lane) |
| `FloatingWorkspacePanel` | 2 | FloatingPanePanel | V1 (pane lane) |
| `WorkspacePane` | 2 | PreviewPane | V1 (pane lane) |
| `FloatingWorkspacePane` | 2 | FloatingPaneSettings | V1 (pane lane) |
| `FloatingWorkspaceSection` | 2 | FloatingPaneSection | V1 (pane lane) |
| `FloatingWorkspaceSegment` | 2 | FloatingPaneSegment | V1 (pane lane) |
| `paneWorkspaceId` | 2 | layoutKey | V1 (pane lane); TabItem prop alias of the layout key |
| `WorkspaceWindow` | 2 | PaneWindow | V1 (pane lane); its inner PaneWindow becomes PaneWindowBody in V1 |
| `activeTabByWorkspace` | 2 | frontTabByKey | V1 (pane lane); the parameter activeSessionByWorkspace is passed into (side-chat-actions) |
| `floatingWorkspaceEnabled` | 2 | (V1; stored key kept or migrated) | stored settings field: not renamed mechanically |
| `floatingWorkspaceTriggerLocation` | 2 | (V1; stored key kept or migrated) | stored settings field: not renamed mechanically |

# Excluded

| Name | Uses | Why |
|---|---|---|
| `activeWorkspaceId` | 3 | only LegacyLayout.activeWorkspaceId is left: a JSON key read once from the stored 'zomfy.layout.v1'; never renamed |
| `WINDOW_WORKSPACE_ID` | 2 | gone since W5; two stale test mocks (host-snapshots, threads-store) still name it, the pane lane renames them to WINDOW_ID |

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
| `ORCA_WORKSPACE_NAME` | 1 | question: Orca's setup-script variable, kept for Orca compatibility unless told otherwise |

# Meaning 1: the folder record → Folder

Names with a note (a decision or a non-mechanical name) first, then the mechanical ones, most used
first. The pane lane's review moved `tabWorkspaceId`, `workspaceOfTab`, `focusedWorkspaceId` and the
other folder ids next to the panes here.

| Name | Uses | Where used | New name | Note |
|---|---|---|---|---|
| `WorkspaceManager` | 47 | daemon 47 | `ProjectRegistry` | decided 2026-12-06: it keeps projects and their folders |
| `WorkspaceLayout` (packages/protocol, packages/daemon) | 30 | desktop 21, daemon 7, protocol 2 | `FolderLayout` | a folder's repositories |
| `workspaceForFolder` | 10 | daemon 10 | `folderAtPath` | the mechanical name would repeat itself |
| `WorkspaceNode` | 3 | mobile 3 | `FolderNode` | mobile app |
| `list_workspaces` | 2 | protocol 1, desktop 1 | `list_projects` | decided 2026-12-06: agent tool; lists projects and their folders; no alias |
| `create_workspace` | 2 | protocol 1, daemon 1 | `create_worktree` | decided 2026-12-06: agent tool; it makes a git worktree; no alias |
| `activeWorkspace` | 2 | desktop 2 | `placeForNew` | AutomationsPage local holding usePlaceForNew() (pane lane review) |
| `ZOMFY_WORKSPACE_NAME` | 1 | daemon 1 | `ZOMFY_FOLDER_NAME` | decided 2026-12-06: setup-script variable, replaced; the old one is not kept |
| `workspaceId` (everywhere else) | 2318 | desktop 1686, daemon 561, protocol 64, mobile 7 | `folderId` |  |
| `workspace` | 1382 | daemon 661, desktop 655, protocol 57, mobile 7, relay 1, relay-contract 1 | `folder` |  |
| `workspaces` | 515 | daemon 342, desktop 151, mobile 16, protocol 6 | `folders` |  |
| `allWorkspaces` | 190 | desktop 190 | `allFolders` |  |
| `Workspace` | 178 | daemon 113, desktop 46, protocol 13, mobile 6 | `Folder` |  |
| `workspaceRoot` | 69 | daemon 69 | `folderRoot` |  |
| `workspacePath` | 58 | daemon 32, desktop 26 | `folderPath` |  |
| `floatingWorkspaceId` | 48 | desktop 39, mobile 6, daemon 2, protocol 1 | `floatingFolderId` |  |
| `requireWorkspace` | 42 | daemon 42 | `requireFolder` |  |
| `findWorkspace` | 36 | desktop 36 | `findFolder` |  |
| `WORKSPACE_METHODS` | 33 | protocol 33 | `FOLDER_METHODS` |  |
| `selectWorkspace` | 33 | desktop 33 | `selectFolder` |  |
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
| `defaultTerminalWorkspace` | 11 | desktop 11 | `defaultTerminalFolder` |  |
| `tabWorkspaceId` | 11 | desktop 11 | `tabFolderId` |  |
| `workspaceSummary` | 10 | daemon 10 | `folderSummary` |  |
| `containingWorkspace` | 10 | desktop 10 | `containingFolder` |  |
| `Workspaces` | 9 | desktop 5, daemon 2, protocol 1, mobile 1 | `Folders` |  |
| `FLOATING_WORKSPACE_ID` | 9 | daemon 9 | `FLOATING_FOLDER_ID` |  |
| `workspaceName` | 9 | desktop 9 | `folderName` |  |
| `WorkspaceRepo` | 8 | daemon 6, protocol 2 | `FolderRepo` |  |
| `WorkspaceStatusId` | 8 | desktop 6, protocol 2 | `FolderStatusId` |  |
| `WorkspacePatch` | 8 | daemon 3, desktop 3, protocol 2 | `FolderPatch` |  |
| `WorkspaceInspection` | 8 | daemon 4, protocol 2, desktop 2 | `FolderInspection` |  |
| `workspaceIds` | 8 | daemon 5, protocol 2, desktop 1 | `folderIds` |  |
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
| `workspaceOfTab` | 6 | desktop 6 | `folderOfTab` |  |
| `focusedWorkspaceId` | 6 | desktop 6 | `focusedFolderId` |  |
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
| `stepWorkspace` | 4 | desktop 4 | `stepFolder` |  |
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
| `workspaceOfKnownTab` | 3 | desktop 3 | `folderOfKnownTab` |  |
| `showNewWorkspace` | 3 | desktop 3 | `showNewFolder` |  |
| `WorkspacePicker` | 3 | desktop 3 | `FolderPicker` |  |
| `branchesByWorkspace` | 3 | desktop 3 | `branchesByFolder` |  |
| `everyWorkspace` | 3 | desktop 3 | `everyFolder` |  |
| `terminalWorkspaces` | 3 | desktop 3 | `terminalFolders` |  |
| `ParentWorkspaceField` | 3 | desktop 3 | `ParentFolderField` |  |
| `workItemWorkspaceName` | 3 | desktop 3 | `workItemFolderName` |  |
| `showWorkspace` | 3 | desktop 3 | `showFolder` |  |
| `useWorkspaceSummaries` | 3 | desktop 3 | `useFolderSummaries` |  |
| `WorkspaceMenuItems` | 3 | desktop 3 | `FolderMenuItems` |  |
| `WorkspaceCard` | 3 | desktop 3 | `FolderCard` |  |
| `UpdateWorkspaceDialog` | 3 | desktop 3 | `UpdateFolderDialog` |  |
| `useNewWorkspaceRequest` | 3 | desktop 3 | `useNewFolderRequest` |  |
| `workspaceFiles` | 3 | desktop 3 | `folderFiles` |  |
| `fileWorkspaceId` | 3 | desktop 3 | `fileFolderId` |  |
| `usePaneSidebarWorkspaceId` | 3 | desktop 3 | `usePaneSidebarFolderId` |  |
| `sidebarWorkspace` | 3 | desktop 3 | `sidebarFolder` |  |
| `useWorkspacePlace` | 3 | desktop 3 | `useFolderPlace` |  |
| `draggedWorkspace` | 3 | desktop 3 | `draggedFolder` |  |
| `selectWorkspaceByIndex` | 3 | desktop 3 | `selectFolderByIndex` |  |
| `workspaceLists` | 3 | desktop 3 | `folderLists` |  |
| `workspaceFileOf` | 3 | desktop 3 | `folderFileOf` |  |
| `visibleWorkspaceIds` | 3 | desktop 3 | `visibleFolderIds` |  |
| `listWorkspaces` | 3 | desktop 3 | `listFolders` |  |
| `paneSidebarWorkspaceId` | 3 | desktop 3 | `paneSidebarFolderId` |  |
| `fromWorkspaceId` | 3 | desktop 3 | `fromFolderId` |  |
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
| `ownSidebarWorkspace` | 2 | desktop 2 | `ownSidebarFolder` |  |
| `UNLISTED_WORKSPACE_WAIT_MS` | 2 | desktop 2 | `UNLISTED_FOLDER_WAIT_MS` |  |
| `WorkspaceColumns` | 2 | desktop 2 | `FolderColumns` |  |
| `openOutsideWorkspace` | 2 | desktop 2 | `openOutsideFolder` |  |
| `TerminalPlaceWorkspace` | 2 | desktop 2 | `TerminalPlaceFolder` |  |
| `currentWorkspaceId` | 2 | desktop 2 | `currentFolderId` |  |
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
| `apps/desktop/src/app/workspace-start.ts` | 1 | `folder-start.ts` |  |
| `apps/desktop/src/components/FloatingWorkspace.tsx` | 2 | `FloatingPane.tsx` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/WorkspaceColumns.tsx` | 2 | `MainArea.tsx` | V1 (pane lane) |
| `apps/desktop/src/components/WorkspaceTabs.tsx` | 2 | `PaneArea.tsx` | V1 (pane lane) |
| `apps/desktop/src/components/WorkspaceWindow.tsx` | 2 | `PaneWindow.tsx` | V1 (pane lane) |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceResizeHandles.tsx` | 2 | `floating-pane/FloatingPaneResizeHandles.tsx` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceToggleButton.tsx` | 2 | `floating-pane/FloatingPaneToggleButton.tsx` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceTriggerMenu.tsx` | 2 | `floating-pane/FloatingPaneTriggerMenu.tsx` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/FloatingWorkspaceWindowControls.tsx` | 2 | `floating-pane/FloatingPaneWindowControls.tsx` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/floating-workspace-panel-bounds.ts` | 2 | `floating-pane/floating-pane-panel-bounds.ts` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/floating-workspace-trigger-position.ts` | 2 | `floating-pane/floating-pane-trigger-position.ts` | V1 (pane lane), following its component names |
| `apps/desktop/src/components/floating-workspace/use-floating-workspace-trigger.ts` | 2 | `floating-pane/use-floating-pane-trigger.ts` | V1 (pane lane), following its component names |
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
| `apps/desktop/src/components/tab-layout/workspace-panels.tsx` | 2 | `project-panels.tsx` | V1 (pane lane) |
| `apps/desktop/src/components/tab-layout/workspace-tab-model.ts` | 2 | `tab-model.ts` | V1 (pane lane) |
| `apps/desktop/src/components/terminal/TerminalWorkspaceDialogs.tsx` | 1 | `TerminalFolderDialogs.tsx` |  |
| `apps/desktop/src/components/workspace-dialogs.tsx` | 1 | `folder-dialogs.tsx` |  |
| `apps/desktop/src/lib/lsp/lsp-workspace-edit.ts` | 3 | `lsp-workspace-edit.ts` | LSP |
| `apps/desktop/src/lib/workspace-name-suggestion.ts` | 1 | `folder-name-suggestion.ts` |  |
| `apps/desktop/src/lib/workspace-navigation.ts` | 1 | `folder-navigation.ts` |  |
| `apps/desktop/src/lib/workspace-window.ts` | 2 | `windows.ts` | V1 (pane lane) |
| `apps/desktop/tests/panes-as-workspaces.test.ts` | 2 | `(pane lane)` | the panes spec's test |
| `apps/desktop/tests/workspace-status.test.ts` | 1 | `folder-status.test.ts` |  |
| `packages/daemon/src/handlers/workspace-handlers.ts` | 1 | `folder-handlers.ts` |  |
| `packages/daemon/src/workspace-file-bytes.ts` | 1 | `folder-file-bytes.ts` |  |
| `packages/daemon/src/workspace-file-lines.ts` | 1 | `folder-file-lines.ts` |  |
| `packages/daemon/src/workspace-file-list.ts` | 1 | `folder-file-list.ts` |  |
| `packages/daemon/src/workspace-file-ops.ts` | 1 | `folder-file-ops.ts` |  |
| `packages/daemon/src/workspace-files.ts` | 1 | `folder-files.ts` |  |
| `packages/daemon/src/workspace-git-summary.ts` | 1 | `folder-git-summary.ts` |  |
| `packages/daemon/src/workspace-manager.ts` | 1 | `project-registry.ts` | named after its class, ProjectRegistry |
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
| method | `_harness/workspaces/cleanupLastRun` | `_harness/folders/cleanupLastRun` | R1 (one shot) |
| method | `_harness/workspaces/cleanupList` | `_harness/folders/cleanupList` | R1 (one shot) |
| method | `_harness/workspaces/create` | `_harness/folders/create` | R1 (one shot) |
| method | `_harness/workspaces/createScratch` | `_harness/folders/createScratch` | R1 (one shot) |
| method | `_harness/workspaces/freeSpace` | `_harness/folders/freeSpace` | R1 (one shot) |
| method | `_harness/workspaces/inspect` | `_harness/folders/inspect` | R1 (one shot) |
| method | `_harness/workspaces/leftoverRemove` | `_harness/folders/leftoverRemove` | R1 (one shot) |
| method | `_harness/workspaces/remove` | `_harness/folders/remove` | R1 (one shot) |
| method | `_harness/workspaces/reorder` | `_harness/folders/reorder` | R1 (one shot) |
| method | `_harness/workspaces/sizes` | `_harness/folders/sizes` | R1 (one shot) |
| method | `_harness/workspaces/summaries` | `_harness/folders/summaries` | R1 (one shot) |
| method | `_harness/workspaces/update` | `_harness/folders/update` | R1 (one shot) |
| agent tool | `create_workspace` | `create_worktree` | R1 (one shot, no alias) |
| agent tool | `list_workspaces` | `list_projects` | R1 (one shot, no alias) |
| stored | `state.json: workspaces (and parentWorkspaceId, homeWorkspaceId)` | `folders (parentFolderId, homeFolderId)` | R1, migrated once at load |
| stored | `sessions/index.json: workspaceId` | `folderId` | R1, migrated once at load |
| stored | `zomfy.layout.v1: activeWorkspaceId, activeSessionByWorkspace (fields)` | `kept (read as stored)` | never |
| stored | `settings: floatingWorkspaceEnabled, floatingWorkspaceTriggerLocation` | `(V1: kept or migrated)` | V1 |
| stored | `zomfy.floating-workspace.panel-bounds.v1` | `(pane lane)` | V1 |
| stored | `zomfy.floating-workspace.trigger-position.v1` | `(pane lane)` | V1 |

Wire fields (`workspaceId` 64 declarations in the protocol, `workspaces`, `parentWorkspaceId`,
`homeWorkspaceId`, `floatingWorkspaceId`, `workspaceIds`) follow their identifier rows and change in R1
with every user of them (daemon, desktop, relay contract, phone app).

# Translations

148 lines in `apps/desktop/src/i18n/ja/` (shell 81, pages 43, chat 15, 9 elsewhere) and 101 English
keys say workspace. They are classified with R4, string by string, as meaning 1 (reworded here) or 2
(the pane lane's), not in this table: a string is not a declaration.

**R4 done on `refactor/r4-folder-strings`** (the pane lane, 2026-12-06). Classified string by string: the
Japanese already said フォルダー or ワークツリー for every folder-record string, so the English keys were
reworded to match it (about 75 keys: a git place that is made, cleaned up or branched from is a
**worktree**; any other place, or one that may be either, is a **folder**; the project's main checkout is
its **main folder**), keys renamed with their Japanese entries, and the five Japanese entries no code used
any more removed. The notification and trigger placeholders `{workspace}` became `{folder}`; the code's own
names (`workspace` locals, `allWorkspaces`) are left to R3. The split area's strings were already "pane"
(V1). Left as they are: Slack's own "workspace" (the relay setup), and the device scope id
`workspaces:operate`, a stored and wire key that goes with R1/R2 (its labels say Folders / フォルダーの操作
now). No string here is a stored key, so no migration was needed.

# TP3

After this table is agreed: rule `TP3-retired-workspace-names` counts, per file, occurrences of the
meaning-1 names in this table (outside meaning-3 rows and the meaning-2 `where` scopes) in the folders
above; its first baseline is the count on the day it lands (at most about 5,900 occurrences today: the layout-key uses of `workspaceId` are counted with it here), recorded
through `approvals.json` under the projects-open-as-panes decision, and goes down with R1–R3 to 0, then turns to error.

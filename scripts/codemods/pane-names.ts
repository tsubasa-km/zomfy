#!/usr/bin/env bun
// Rename for the pane lane (docs/refactor/plan/project-panes.md, leaf V1a): the pane-side names of the
// Workspace rename table (scripts/codemods/workspace-rename-table.json, meaning 2) get their new names.
//
//   bun scripts/codemods/pane-names.ts
//
// Each declaration is renamed through the TypeScript language service (ts-morph's rename), so every
// reference in apps/desktop/src and apps/desktop/tests follows and a name that only contains the old one
// elsewhere is left alone. Stored keys are not touched here: their one-time migrations are code changes of
// their own. `workspaceId` as a layout key is not in this list either: which ones are is decided per file
// (leaf V1b). Prints each rename and how many places it changed.

import { Node, Project, SyntaxKind } from 'ts-morph'
import { join } from 'node:path'

const DESKTOP = join(import.meta.dir, '..', '..', 'apps', 'desktop')

/** Old name, new name, and the file (under apps/desktop/src) that declares it. */
const RENAMES: [string, string, string][] = [
  // The inner component first: WorkspaceWindow takes its name.
  ['PaneWindow', 'PaneWindowBody', 'components/WorkspaceWindow.tsx'],
  ['WorkspaceWindow', 'PaneWindow', 'components/WorkspaceWindow.tsx'],
  ['WorkspaceTab', 'Tab', 'components/tab-layout/workspace-tab-model.ts'],
  ['useWorkspaceTabs', 'useTabs', 'components/tab-layout/workspace-tab-model.ts'],
  ['closeWorkspaceTabs', 'closeTabs', 'components/tab-layout/workspace-tab-model.ts'],
  ['syncWorkspaceFocus', 'syncFrontTab', 'components/tab-layout/workspace-tab-model.ts'],
  ['WorkspaceLayout', 'WindowLayout', 'features/layout/model/tab-layout-store.ts'],
  ['WorkspaceTabs', 'PaneArea', 'components/WorkspaceTabs.tsx'],
  ['WorkspaceMain', 'MainArea', 'components/WorkspaceColumns.tsx'],
  ['installWorkspaceWindows', 'installPaneWindows', 'lib/workspace-window.ts'],
  ['layoutWorkspaceId', 'layoutKey', 'components/tab-layout/tab-group-commands.ts'],
  ['reconcileWorkspacePanes', 'reconcileTerminalPanes', 'components/terminal/terminal-pane-commands.ts'],
  ['useWorkspacePanels', 'useProjectPanels', 'components/tab-layout/workspace-panels.tsx'],
  ['useWorkspacePanel', 'useProjectPanel', 'components/tab-layout/workspace-panels.tsx'],
  ['WorkspacePanelView', 'ProjectPanelView', 'components/tab-layout/workspace-panels.tsx'],
  ['WorkspacePanel', 'ProjectPanel', 'components/tab-layout/workspace-panels.tsx'],
  ['FloatingWorkspace', 'FloatingPane', 'components/FloatingWorkspace.tsx'],
  ['FloatingWorkspacePanel', 'FloatingPanePanel', 'components/FloatingWorkspace.tsx'],
  ['FloatingWorkspaceTriggerMenu', 'FloatingPaneTriggerMenu', 'components/floating-workspace/FloatingWorkspaceTriggerMenu.tsx'],
  ['FloatingWorkspaceTriggerLocation', 'FloatingPaneTriggerLocation', 'stores/settings-store.ts'],
  ['useFloatingWorkspaceTrigger', 'useFloatingPaneTrigger', 'components/floating-workspace/use-floating-workspace-trigger.ts'],
  ['FloatingWorkspaceToggleButton', 'FloatingPaneToggleButton', 'components/floating-workspace/FloatingWorkspaceToggleButton.tsx'],
  ['FloatingWorkspaceWindowControls', 'FloatingPaneWindowControls', 'components/floating-workspace/FloatingWorkspaceWindowControls.tsx'],
  ['FloatingWorkspaceResizeHandles', 'FloatingPaneResizeHandles', 'components/floating-workspace/FloatingWorkspaceResizeHandles.tsx'],
  ['FloatingWorkspaceSection', 'FloatingPaneSection', 'components/settings/AppearancePane.tsx'],
  ['FloatingWorkspaceSegment', 'FloatingPaneSegment', 'components/status-bar/status-bar-segments.tsx'],
  ['WorkspacePane', 'PreviewPane', 'components/layout-preview/ProjectGridPreview.tsx'],
  ['paneWorkspaceId', 'layoutKey', 'components/tab-layout/TabItem.tsx'],
  ['activeTabByWorkspace', 'frontTabByKey', 'side-chat-actions.ts'],
  ['activeSessionByWorkspace', 'frontTabByKey', 'session-store.ts'],
  ['floatingWorkspaceEnabled', 'floatingPaneEnabled', 'stores/settings-store.ts'],
  ['floatingWorkspaceTriggerLocation', 'floatingPaneTriggerLocation', 'stores/settings-store.ts']
]

const project = new Project({ tsConfigFilePath: join(DESKTOP, 'tsconfig.json') })
project.addSourceFilesAtPaths(join(DESKTOP, 'tests/**/*.ts'))

for (const [from, to, file] of RENAMES) {
  const source = project.getSourceFileOrThrow(join(DESKTOP, 'src', file))
  // The declaring identifier: a function, class, interface, type, variable, parameter, property or binding.
  const declaration = source.getDescendantsOfKind(SyntaxKind.Identifier).find((id) => {
    if (id.getText() !== from) return false
    const parent = id.getParent()
    return (
      Node.isFunctionDeclaration(parent) ||
      Node.isInterfaceDeclaration(parent) ||
      Node.isTypeAliasDeclaration(parent) ||
      Node.isClassDeclaration(parent) ||
      Node.isVariableDeclaration(parent) ||
      Node.isParameterDeclaration(parent) ||
      Node.isPropertySignature(parent) ||
      Node.isPropertyDeclaration(parent) ||
      Node.isBindingElement(parent)
    )
  })
  if (!declaration) throw new Error(`${from}: no declaration in ${file}`)
  const places = declaration.findReferencesAsNodes().length + 1
  declaration.rename(to, { renameInStrings: false, renameInComments: false, usePrefixAndSuffixText: false })
  console.log(`${from} -> ${to}: ${places} places`)
}

project.saveSync()

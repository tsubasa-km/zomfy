#!/usr/bin/env bun
// Rename for the pane lane (docs/refactor/plan/project-panes.md, leaf V1b): a `workspaceId` (or V1a's leftover
// `layoutWorkspaceId`) that names a tab layout becomes `layoutKey`, decided function by function. Functions
// that use the value as a folder too (openBrowserTab, duplicateBrowserTab, a closed tab's own workspaceId)
// keep their name: those are the folder record's (the Workspace rename table's meaning 1).
//
//   bun scripts/codemods/pane-layout-keys.ts
//
// A parameter is renamed through the language service, so its uses in the function follow; a component's
// prop is renamed on its props type, so the destructuring and every caller's JSX attribute follow.

import { Node, Project, SyntaxKind, type FunctionDeclaration, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const DESKTOP = join(import.meta.dir, '..', '..', 'apps', 'desktop')

/** File (under apps/desktop/src), the functions whose `param` is a layout key. */
const PARAMS: [string, string[], string][] = [
  [
    'features/layout/model/tab-layout-store.ts',
    ['layoutFor', 'setLayout', 'storeReconciledLayout', 'activateInGroup', 'setPaneProject', 'focusGroup', 'removeTabsFromLayout', 'moveTab', 'splitWithTab', 'canSplitTab', 'closeGroupLayout', 'setSplitRatio', 'previewTabOf', 'setPreviewTab', 'pushClosedTab', 'popClosedTab', 'placeTab', 'renameTab'],
    'workspaceId'
  ],
  ['components/tab-layout/tab-model.ts', ['useTabs', 'syncFrontTab', 'selectLayoutTab', 'activateTab', 'closeTabs'], 'workspaceId'],
  ['components/tab-layout/tab-group-commands.ts', ['focusGroup', 'splitTabTo', 'moveTabTo', 'closeGroup'], 'workspaceId'],
  ['components/tab-layout/tab-group-commands.ts', ['openChatAt', 'openProjectAt', 'openDrawerTabAt', 'placeTabsAt'], 'layoutWorkspaceId']
]

/** File, the components (or hooks) whose props object has a `workspaceId` that is a layout key. */
const PROPS: [string, string[]][] = [
  ['components/PaneArea.tsx', ['PaneArea']],
  ['components/tab-layout/TabGroupPane.tsx', ['TabGroupPane']],
  ['components/tab-layout/TabItem.tsx', ['TabItem']],
  ['components/tab-layout/TabContextMenu.tsx', ['TabContextMenu']],
  ['components/tab-layout/SplitLayout.tsx', ['SplitLayout']],
  ['components/tab-layout/use-tab-keyboard.tsx', ['useTabKeyboard']]
]

const project = new Project({ tsConfigFilePath: join(DESKTOP, 'tsconfig.json') })
project.addSourceFilesAtPaths(join(DESKTOP, 'tests/**/*.ts'))
const file = (path: string): SourceFile => project.getSourceFileOrThrow(join(DESKTOP, 'src', path))

/** A function declaration, or a function a `const` or `memo(...)` holds, by name. */
function functionNamed(source: SourceFile, name: string): FunctionDeclaration | Node {
  const declared = source.getFunction(name)
  if (declared) return declared
  const holder = source.getVariableDeclaration(name)
  const fn = holder?.getInitializer()?.getFirstDescendant((n) => Node.isArrowFunction(n) || Node.isFunctionExpression(n))
  if (!fn) throw new Error(`${name}: no function in ${source.getFilePath()}`)
  return fn
}

for (const [path, names, param] of PARAMS) {
  for (const name of names) {
    const fn = functionNamed(file(path), name)
    const parameter = fn.getFirstDescendant((n) => Node.isParameterDeclaration(n) && n.getName() === param)
    if (!parameter || !Node.isParameterDeclaration(parameter)) throw new Error(`${name}: no parameter ${param}`)
    parameter.getNameNode().rename('layoutKey')
    console.log(`${path} ${name}(${param}) -> layoutKey`)
  }
}

for (const [path, names] of PROPS) {
  for (const name of names) {
    const fn = functionNamed(file(path), name)
    const props = fn.getFirstDescendantByKind(SyntaxKind.Parameter)
    const member = props?.getFirstDescendant((n) => Node.isPropertySignature(n) && n.getName() === 'workspaceId')
    if (!member || !Node.isPropertySignature(member)) throw new Error(`${name}: no workspaceId prop`)
    member.getNameNode().rename('layoutKey')
    console.log(`${path} <${name} workspaceId> -> layoutKey`)
  }
}

project.saveSync()

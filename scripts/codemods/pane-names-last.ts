#!/usr/bin/env bun
// Rename for the pane lane, the last pane-side names (docs/refactor/plan/project-panes.md, leaf V1c), after
// the folder record's R3: a dragged tab's and the keyboard's tab context's `workspaceId`, which name a tab
// layout, become `layoutKey`, and layoutKeyOf's parameter, a layout key or a folder that names its layout,
// becomes `keyOrFolder`. Through the language service, so every use follows.
//
//   bun scripts/codemods/pane-names-last.ts

import { Node, Project, SyntaxKind } from 'ts-morph'
import { join } from 'node:path'

const DESKTOP = join(import.meta.dir, '..', '..', 'apps', 'desktop')
const project = new Project({ tsConfigFilePath: join(DESKTOP, 'tsconfig.json') })
project.addSourceFilesAtPaths(join(DESKTOP, 'tests/**/*.ts'))
const file = (path: string) => project.getSourceFileOrThrow(join(DESKTOP, 'src', path))

/** An interface's property. */
function renameProperty(path: string, iface: string, from: string, to: string): void {
  const member = file(path).getInterfaceOrThrow(iface).getPropertyOrThrow(from)
  member.getNameNode().rename(to)
  console.log(`${path} ${iface}.${from} -> ${to}`)
}

renameProperty('components/tab-layout/tab-drag.ts', 'DraggedTab', 'workspaceId', 'layoutKey')
renameProperty('components/tab-layout/pane-split-commands.ts', 'TabContext', 'workspaceId', 'layoutKey')

// activeTabContext's own local of the same name.
const context = file('components/tab-layout/pane-split-commands.ts').getFunctionOrThrow('activeTabContext')
const local = context.getDescendantsOfKind(SyntaxKind.VariableDeclaration).find((v) => v.getName() === 'workspaceId')
if (local) {
  local.getNameNode().rename('layoutKey')
  console.log('activeTabContext: local workspaceId -> layoutKey')
}

const layoutKeyOf = file('lib/layout-key.ts').getFunctionOrThrow('layoutKeyOf')
const parameter = layoutKeyOf.getParameters().find((p) => p.getName() === 'workspaceId')
if (!parameter || !Node.isParameterDeclaration(parameter)) throw new Error('layoutKeyOf: no workspaceId parameter')
parameter.getNameNode().rename('keyOrFolder')
console.log('layoutKeyOf(workspaceId) -> keyOrFolder')

project.saveSync()

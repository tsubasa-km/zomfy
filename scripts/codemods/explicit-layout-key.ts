#!/usr/bin/env bun
// Codemod for plan leaf W3a (docs/refactor/plan/project-panes.md): the tab layout store stops resolving a
// workspace id to the layout its tabs live in through a callback slot (setTabScopeResolver, rule R1);
// callers say which layout they mean, through session-store's layoutKeyOf, which knows the windows.
//
//   bun scripts/codemods/explicit-layout-key.ts
//
// In apps/desktop/src: every call to a tab-layout-store action that takes a workspace id as its first
// argument gets that argument wrapped in layoutKeyOf(…), unless it is WINDOW_TABS or already wrapped;
// every tabScope(x) becomes layoutKeyOf(x); layoutKeyOf is imported from '@/session-store' (added to the
// file's import of it when there is one). session-store.ts itself defines layoutKeyOf and imports nothing.
// layoutKeyOf(key) of a layout key is that key, so a caller that already passed one keeps its layout.

import { Node, Project, SyntaxKind, type SourceFile } from 'ts-morph'
import { join, relative } from 'node:path'
import { readdirSync, statSync } from 'node:fs'

const ROOT = join(import.meta.dir, '..', '..')
const ACTIONS = new Set([
  'layoutFor', 'storeReconciledLayout', 'activateInGroup', 'setPaneProject', 'focusGroup', 'removeTabsFromLayout', 'moveTab',
  'splitWithTab', 'canSplitTab', 'closeGroupLayout', 'setSplitRatio', 'previewTabOf', 'setPreviewTab', 'pushClosedTab', 'popClosedTab',
  'placeTab', 'renameTab',
])
const STORE = '@/stores/tab-layout-store'
const SESSION = '@/session-store'

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    if (statSync(join(ROOT, path)).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

function rewrite(file: SourceFile, path: string): boolean {
  const fromStore = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === STORE)
  if (!fromStore) return false
  const imported = new Set(fromStore.getNamedImports().map((i) => i.getName()))
  let changed = false
  // Innermost first, so a replaced node is never visited again.
  const calls = file.getDescendantsOfKind(SyntaxKind.CallExpression).reverse()
  for (const call of calls) {
    if (call.wasForgotten()) continue
    const callee = call.getExpression()
    if (!Node.isIdentifier(callee) || !imported.has(callee.getText())) continue
    const name = callee.getText()
    const [first] = call.getArguments()
    if (!first) continue
    if (name === 'tabScope') {
      call.replaceWithText(`layoutKeyOf(${first.getText()})`)
      changed = true
    } else if (ACTIONS.has(name)) {
      const text = first.getText()
      if (text === 'WINDOW_TABS' || text.startsWith('layoutKeyOf(')) continue
      first.replaceWithText(`layoutKeyOf(${text})`)
      changed = true
    }
  }
  if (!changed) return false
  const tabScopeImport = fromStore.getNamedImports().find((i) => i.getName() === 'tabScope')
  if (tabScopeImport) tabScopeImport.remove()
  if (fromStore.getNamedImports().length === 0 && !fromStore.getDefaultImport() && !fromStore.getNamespaceImport()) fromStore.remove()
  if (path.endsWith('/session-store.ts')) return true
  const session = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === SESSION && !d.isTypeOnly())
  if (session) {
    if (!session.getNamedImports().some((i) => i.getName() === 'layoutKeyOf')) session.addNamedImport('layoutKeyOf')
  } else {
    file.insertImportDeclaration(0, { moduleSpecifier: SESSION, namedImports: ['layoutKeyOf'] })
  }
  return true
}

const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true, manipulationSettings: { useTrailingCommas: false } })
const changed: string[] = []
for (const path of sources('apps/desktop/src')) {
  if (path.endsWith('/stores/tab-layout-store.ts')) continue
  if (rewrite(project.addSourceFileAtPath(join(ROOT, path)), path)) changed.push(path)
}
project.saveSync()
console.log(`explicit-layout-key: rewrote ${changed.length} files`)
for (const p of changed) console.log(`  ${relative(ROOT, join(ROOT, p))}`)

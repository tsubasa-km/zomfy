#!/usr/bin/env bun
// Codemod for plan step L20 (docs/refactor/plan/threads-store.md): imports of what session-store only
// re-exports go to where it lives, and the `Session` alias becomes the thread's record type.
//
//   bun scripts/codemods/session-store-reexports.ts <file>...    paths relative to the repo root
//
//   HostId, LOCAL_HOST        -> '@/features/projects'
//   ChatImage, ThreadItem     -> '@/features/threads' (inside features/threads: its model/types)
//   Session                   -> ThreadRecord, from the same place as ThreadItem; every use renamed
// Type-only stays type-only. It stops when a file already declares a ThreadRecord of its own.

import { Node, Project, SyntaxKind, type ImportDeclaration, type SourceFile } from 'ts-morph'
import { dirname, join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const THREADS_TYPES = join(ROOT, 'apps/desktop/src/features/threads/model/types.ts')

const isSessionStore = (d: ImportDeclaration) => /(^@\/|^\.{1,2}\/)(.*\/)?session-store(\.ts)?$/.test(d.getModuleSpecifierValue())

function threadsFrom(file: SourceFile): string {
  const path = file.getFilePath()
  if (!path.replace(/\\/g, '/').includes('/apps/desktop/src/features/threads/')) return '@/features/threads'
  const rel = relative(dirname(path), THREADS_TYPES).replace(/\\/g, '/').replace(/\.ts$/, '')
  return rel.startsWith('.') ? rel : `./${rel}`
}

type Move = { from: string; name: string; typeOnly: boolean }

function addImport(file: SourceFile, at: number, from: string, names: { name: string; typeOnly: boolean }[]): void {
  const existing = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === from && !d.isTypeOnly())
  if (existing) {
    for (const n of names) {
      if (!existing.getNamedImports().some((i) => i.getName() === n.name)) existing.addNamedImport(n.typeOnly ? { name: n.name, isTypeOnly: true } : n.name)
    }
    return
  }
  const allTypes = names.every((n) => n.typeOnly)
  const list = names
    .map((n) => (n.typeOnly && !allTypes ? `type ${n.name}` : n.name))
    .sort((a, b) => a.replace(/^type /, '').localeCompare(b.replace(/^type /, '')))
  file.insertText(at, `import ${allTypes ? 'type ' : ''}{ ${list.join(', ')} } from '${from}'\n`)
}

function rewrite(file: SourceFile): boolean {
  let changed = false
  let renameSession = false
  const MOVABLE = new Set(['HostId', 'LOCAL_HOST', 'ChatImage', 'ThreadItem', 'Session'])
  const movable = (d: ImportDeclaration) => isSessionStore(d) && d.getNamedImports().some((i) => !i.getAliasNode() && MOVABLE.has(i.getName()))
  // One declaration at a time, found again each time: an edit leaves the others' nodes stale.
  for (let store = file.getImportDeclarations().find(movable); store; store = file.getImportDeclarations().find(movable)) {
    const declTypeOnly = store.isTypeOnly()
    const start = store.getStart()
    const moves: Move[] = []
    for (const spec of store.getNamedImports()) {
      const name = spec.getName()
      const typeOnly = declTypeOnly || spec.isTypeOnly()
      if (spec.getAliasNode()) continue
      if (name === 'HostId' || name === 'LOCAL_HOST') moves.push({ from: '@/features/projects', name, typeOnly })
      else if (name === 'ChatImage' || name === 'ThreadItem') moves.push({ from: threadsFrom(file), name, typeOnly })
      else if (name === 'Session') {
        renameSession = true
        moves.push({ from: threadsFrom(file), name: 'ThreadRecord', typeOnly })
      } else continue
      spec.remove()
    }
    if (moves.length === 0) continue
    changed = true
    const groups = new Map<string, { name: string; typeOnly: boolean }[]>()
    for (const m of moves) groups.set(m.from, [...(groups.get(m.from) ?? []), { name: m.name, typeOnly: m.typeOnly }])
    // Where the new imports go: after the session-store import, or in its place once it is empty.
    let at = start
    if (!store.wasForgotten()) {
      if (store.getNamedImports().length === 0 && !store.getDefaultImport() && !store.getNamespaceImport()) store.remove()
      else at = store.getEnd() + 1
    }
    for (const [from, names] of [...groups].reverse()) addImport(file, at, from, names)
  }
  if (renameSession) {
    const own = file
      .getDescendantsOfKind(SyntaxKind.Identifier)
      .some((i) => i.getText() === 'ThreadRecord' && !i.getFirstAncestorByKind(SyntaxKind.ImportDeclaration))
    if (own) throw new Error(`${file.getFilePath()}: already uses a ThreadRecord`)
    const refs = file.getDescendantsOfKind(SyntaxKind.Identifier).filter((id) => {
      if (id.getText() !== 'Session' || id.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)) return false
      const parent = id.getParent()
      // Only references to the imported type, not a property or member named Session.
      if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === id) return false
      if (Node.isQualifiedName(parent) && parent.getRight() === id) return false
      return true
    })
    for (const id of refs.reverse()) id.replaceWithText('ThreadRecord')
  }
  return changed
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) throw new Error('usage: bun scripts/codemods/session-store-reexports.ts <file>...')
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true })
  let changed = 0
  for (const path of files) if (rewrite(project.addSourceFileAtPath(join(ROOT, path)))) changed++
  project.saveSync()
  console.log(`session-store-reexports: rewrote ${changed} of ${files.length} files.`)
}

if (import.meta.main) main()

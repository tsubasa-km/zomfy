#!/usr/bin/env bun
// Codemod for plan step L18 (docs/refactor/plan/threads-store.md): the thread writers leave session-store
// for the threads feature's write API (features/threads/model/thread-writes.ts).
//
//   bun scripts/codemods/thread-writers.ts <file>...    paths relative to the repo root
//
// In each file, the named imports below move from session-store to '@/features/threads' (to '../model'
// inside features/threads), renamed where the write API names them differently, with every use renamed:
//   beginSend, endSend, beginAsk, overlayThread, updateTranscript, markLoaded
//   mergeSessions -> applyThreadList, removeSessions -> removeThreads
// addSession is not moved: it split into addThread (features/threads) and showNewChat (session-store's
// layout), whose callers are fixed by hand.

import { Project, SyntaxKind, type ImportDeclaration, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const MOVED: Record<string, string> = {
  beginSend: 'beginSend',
  endSend: 'endSend',
  beginAsk: 'beginAsk',
  overlayThread: 'overlayThread',
  updateTranscript: 'updateTranscript',
  markLoaded: 'markLoaded',
  mergeSessions: 'applyThreadList',
  removeSessions: 'removeThreads',
}

const isSessionStore = (d: ImportDeclaration) => /(^@\/|^\.{1,2}\/)(.*\/)?session-store(\.ts)?$/.test(d.getModuleSpecifierValue())

function rewrite(file: SourceFile): boolean {
  const store = file.getImportDeclarations().find(isSessionStore)
  if (!store) return false
  const moved: string[] = []
  for (const spec of store.getNamedImports()) {
    const name = spec.getName()
    const target = MOVED[name]
    if (!target || spec.isTypeOnly()) continue
    if (target !== name) {
      for (const id of file.getDescendantsOfKind(SyntaxKind.Identifier)) {
        if (id.getText() === name && !id.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)) id.replaceWithText(target)
      }
    }
    moved.push(target)
    spec.remove()
  }
  if (moved.length === 0) return false
  const inFeature = file.getFilePath().replace(/\\/g, '/').includes('/src/features/threads/')
  const from = inFeature ? '../model' : '@/features/threads'
  const api = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === from && !d.isTypeOnly())
  const anchor = store
  if (store.getNamedImports().length === 0 && !store.getDefaultImport() && !store.getNamespaceImport()) {
    if (api) store.remove()
  }
  if (api) {
    for (const name of moved) if (!api.getNamedImports().some((i) => i.getName() === name)) api.addNamedImport(name)
  } else {
    const line = `import { ${[...moved].sort().join(', ')} } from '${from}'\n`
    if (anchor.wasForgotten()) file.insertText(0, line)
    else if (anchor.getNamedImports().length === 0 && !anchor.getDefaultImport() && !anchor.getNamespaceImport()) anchor.replaceWithText(line.trimEnd())
    else file.insertText(anchor.getEnd() + 1, line)
  }
  return true
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) throw new Error('usage: bun scripts/codemods/thread-writers.ts <file>...')
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true })
  let changed = 0
  for (const path of files) if (rewrite(project.addSourceFileAtPath(join(ROOT, path)))) changed++
  project.saveSync()
  console.log(`thread-writers: rewrote ${changed} of ${files.length} files.`)
}

if (import.meta.main) main()

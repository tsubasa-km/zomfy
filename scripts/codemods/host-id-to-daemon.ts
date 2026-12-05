#!/usr/bin/env bun
// Codemod for plan step L20 (decided 2026-12-04, docs/refactor/plan/threads-store.md): a host id names the
// daemon a link connects to, so HostId and LOCAL_HOST move from features/projects to the daemon layer.
//
//   bun scripts/codemods/host-id-to-daemon.ts <file>...    paths relative to the repo root
//
// Every import of HostId or LOCAL_HOST from '@/features/projects' now comes from '@/daemon/hosts' (from
// './hosts' inside daemon/), keeping type-only as it was. Nothing is renamed.

import { Project, type ImportDeclaration, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const MOVED = new Set(['HostId', 'LOCAL_HOST'])
const isProjects = (d: ImportDeclaration) => d.getModuleSpecifierValue() === '@/features/projects'

function rewrite(file: SourceFile): boolean {
  const inDaemon = file.getFilePath().replace(/\\/g, '/').includes('/apps/desktop/src/daemon/')
  const to = inDaemon ? './hosts' : '@/daemon/hosts'
  let changed = false
  // One declaration at a time, found again each time: an edit leaves the others' nodes stale.
  const movable = (d: ImportDeclaration) => isProjects(d) && d.getNamedImports().some((i) => !i.getAliasNode() && MOVED.has(i.getName()))
  for (let decl = file.getImportDeclarations().find(movable); decl; decl = file.getImportDeclarations().find(movable)) {
    const typeOnly = decl.isTypeOnly()
    const names = decl
      .getNamedImports()
      .filter((i) => !i.getAliasNode() && MOVED.has(i.getName()))
      .map((i) => ({ name: i.getName(), typeOnly: typeOnly || i.isTypeOnly() }))
    const start = decl.getStart()
    for (const spec of decl.getNamedImports()) if (!spec.getAliasNode() && MOVED.has(spec.getName())) spec.remove()
    let at = start
    if (!decl.wasForgotten()) {
      if (decl.getNamedImports().length === 0 && !decl.getDefaultImport() && !decl.getNamespaceImport()) decl.remove()
      else at = decl.getEnd() + 1
    }
    const existing = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === to && !d.isTypeOnly())
    if (existing) {
      for (const n of names) {
        if (!existing.getNamedImports().some((i) => i.getName() === n.name)) existing.addNamedImport(n.typeOnly ? { name: n.name, isTypeOnly: true } : n.name)
      }
    } else {
      const allTypes = names.every((n) => n.typeOnly)
      const list = names.map((n) => (n.typeOnly && !allTypes ? `type ${n.name}` : n.name)).sort((a, b) => a.replace(/^type /, '').localeCompare(b.replace(/^type /, '')))
      file.insertText(at, `import ${allTypes ? 'type ' : ''}{ ${list.join(', ')} } from '${to}'\n`)
    }
    changed = true
  }
  return changed
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) throw new Error('usage: bun scripts/codemods/host-id-to-daemon.ts <file>...')
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true })
  let changed = 0
  for (const path of files) if (rewrite(project.addSourceFileAtPath(join(ROOT, path)))) changed++
  project.saveSync()
  console.log(`host-id-to-daemon: rewrote ${changed} of ${files.length} files.`)
}

if (import.meta.main) main()

#!/usr/bin/env bun
// Move Module for the desktop app (docs/refactor/plan/project-panes.md, leaves P4 and P1b):
//
//   bun scripts/codemods/move-module.ts <from> <to> [--outside <specifier>]     paths relative to the repo root
//
// 1. `git mv <from> <to>`.
// 2. Every import, side-effect import or re-export of the module in apps/desktop/src and apps/desktop/tests
//    names it at its new place, in the form it was written: an '@/' path stays an '@/' path, a relative path
//    stays relative, and a test's path keeps its extension. With `--outside <specifier>` (a feature's index,
//    such as '@/features/layout'), importers outside that feature's folder use the specifier instead.
// 3. The moved module's own relative imports are rewritten to '@/' paths, so they name the same files.
// Nothing is renamed and no code changes.

import { Project, type ExportDeclaration, type ImportDeclaration, type SourceFile } from 'ts-morph'
import { dirname, join, relative } from 'node:path'
import { mkdirSync, readdirSync, statSync } from 'node:fs'

const ROOT = join(import.meta.dir, '..', '..')
const SRC = 'apps/desktop/src/'

const posix = (p: string) => p.replace(/\\/g, '/')
const noExt = (p: string) => p.replace(/\.tsx?$/, '')

/** The repo path (without extension) a specifier names from `importer`, or null for a package. */
function target(importer: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return noExt(SRC + specifier.slice(2))
  if (specifier.startsWith('.')) return noExt(posix(join(dirname(importer), specifier)))
  return null
}

function relativeTo(fromFile: string, toFile: string): string {
  const rel = posix(relative(dirname(fromFile), toFile))
  return rel.startsWith('.') ? rel : `./${rel}`
}

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = `${dir}/${name}`
    if (statSync(join(ROOT, path)).isDirectory()) return name === 'node_modules' ? [] : sources(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

export function moveModule(from: string, to: string, outside: string | null): number {
  mkdirSync(dirname(join(ROOT, to)), { recursive: true })
  const proc = Bun.spawnSync(['git', 'mv', from, to], { cwd: ROOT, stderr: 'pipe' })
  if (proc.exitCode !== 0) throw new Error(`git mv ${from}: ${proc.stderr.toString()}`)
  const feature = outside?.startsWith('@/') ? `${SRC}${outside.slice(2)}/` : null
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true })
  let changed = 0
  for (const path of [...sources('apps/desktop/src'), ...sources('apps/desktop/tests')]) {
    const file: SourceFile = project.addSourceFileAtPath(join(ROOT, path))
    const resolvesFrom = path === to ? from : path
    let edited = false
    const decls: (ImportDeclaration | ExportDeclaration)[] = [...file.getImportDeclarations(), ...file.getExportDeclarations()]
    for (const decl of decls) {
      const specifier = decl.getModuleSpecifierValue()
      if (!specifier) continue
      const named = target(resolvesFrom, specifier)
      if (named === null) continue
      if (named === noExt(from)) {
        const keepExt = /\.tsx?$/.test(specifier)
        let next: string
        if (feature && outside && !path.startsWith(feature) && !path.startsWith('apps/desktop/tests/')) next = outside
        else if (specifier.startsWith('@/')) next = `@/${noExt(to).slice(SRC.length)}`
        else next = relativeTo(path, keepExt ? to : noExt(to))
        decl.setModuleSpecifier(next)
        edited = true
      } else if (path === to && specifier.startsWith('.')) {
        decl.setModuleSpecifier(named.startsWith(SRC) ? `@/${named.slice(SRC.length)}` : relativeTo(to, named))
        edited = true
      }
    }
    if (edited) changed++
  }
  project.saveSync()
  return changed
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--outside')
  const outside = at >= 0 ? args[at + 1]! : null
  const [from, to] = at >= 0 ? args.filter((_, i) => i !== at && i !== at + 1) : args
  if (!from || !to) throw new Error('usage: bun scripts/codemods/move-module.ts <from> <to> [--outside <specifier>]')
  console.log(`move-module: ${from} -> ${to}, rewrote ${moveModule(from, to, outside)} files.`)
}

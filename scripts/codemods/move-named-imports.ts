#!/usr/bin/env bun
// Codemod for Move Function steps (docs/refactor/plan/threads-store.md, L13 and L14b): after functions
// moved from one desktop module to another, every file that imported them from the old module imports
// them from the new one.
//
//   bun scripts/codemods/move-named-imports.ts <from> <to> <name>[,<name>...]
//
// In Git Bash, set MSYS_NO_PATHCONV=1: it otherwise rewrites `@/x` arguments into Windows paths.
//
// `from` and `to` are module specifiers as the desktop writes them (`@/session-store`,
// `@/app/thread-navigation`). An import of `from` by a relative path is matched too. In each file under
// apps/desktop/src and apps/desktop/tests, the named imports in `names` (aliases kept, `type` imports
// included) leave the `from` import, which is removed when nothing is left in it, and join an import of
// `to`, added after it when the file has none. The module `to` itself is left alone. Prints each file
// it changed.

import { Project, type SourceFile } from 'ts-morph'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const DESKTOP = join(ROOT, 'apps', 'desktop')
const SRC = join(DESKTOP, 'src')

const [from, to, list] = process.argv.slice(2)
if (!from || !to || !list) {
  console.error('usage: bun scripts/codemods/move-named-imports.ts <from> <to> <name>[,<name>...]')
  process.exit(1)
}
const names = new Set(list.split(','))

/** The file a desktop module specifier names, without extension, or null for a package. */
function target(file: SourceFile, specifier: string): string | null {
  if (specifier.startsWith('@/')) return resolve(SRC, specifier.slice(2))
  if (specifier.startsWith('.')) return resolve(file.getDirectoryPath(), specifier)
  return null
}

const fromPath = resolve(SRC, from.replace(/^@\//, ''))
const toPath = resolve(SRC, to.replace(/^@\//, ''))
const withoutExt = (p: string) => p.replace(/\.tsx?$/, '')

const project = new Project({ tsConfigFilePath: join(DESKTOP, 'tsconfig.json'), skipAddingFilesFromTsConfig: true })
// Globs take forward slashes, also on Windows.
const glob = (...parts: string[]) => join(...parts).split(sep).join('/')
project.addSourceFilesAtPaths([glob(SRC, '**/*.{ts,tsx}'), glob(DESKTOP, 'tests', '**/*.{ts,tsx}')])

for (const file of project.getSourceFiles()) {
  if (withoutExt(resolve(file.getFilePath())) === toPath) continue
  const imports = file.getImportDeclarations()
  const source = imports.find((d) => target(file, d.getModuleSpecifierValue()) === fromPath)
  if (!source) continue
  const moving = source.getNamedImports().filter((n) => names.has(n.getName()))
  if (moving.length === 0) continue
  const specs = moving.map((n) => ({
    name: n.getName(),
    alias: n.getAliasNode()?.getText(),
    isTypeOnly: n.isTypeOnly() || source.isTypeOnly()
  }))
  for (const n of moving) n.remove()
  const dest = imports.find((d) => target(file, d.getModuleSpecifierValue()) === toPath && !d.isTypeOnly())
  if (dest) dest.addNamedImports(specs)
  else {
    // Written in the file's own style: its quotes and whether it ends statements with semicolons.
    const text = source.getText()
    const quote = text.includes('"') ? '"' : "'"
    const semi = text.trimEnd().endsWith(';') ? ';' : ''
    const named = specs.map((s) => `${s.isTypeOnly ? 'type ' : ''}${s.name}${s.alias ? ` as ${s.alias}` : ''}`).join(', ')
    file.insertStatements(source.getChildIndex() + 1, `import { ${named} } from ${quote}${to}${quote}${semi}`)
  }
  if (source.getNamedImports().length === 0 && !source.getDefaultImport() && !source.getNamespaceImport()) source.remove()
  console.log(relative(ROOT, file.getFilePath()))
}

await project.save()

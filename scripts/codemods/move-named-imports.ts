#!/usr/bin/env bun
// Codemod for Move Function steps (docs/refactor/plan/threads-store.md: L9a, L13, L14, L14b): after
// functions moved from one desktop module to another, every file that imported them from the old module
// imports them from the new one. It finds the importers itself, so none is missed by a hand-made list.
//
//   bun scripts/codemods/move-named-imports.ts <from> <to> <name>[,<name>...]
//
// In Git Bash, set MSYS_NO_PATHCONV=1: it otherwise rewrites `@/x` arguments into Windows paths.
//
// `from` and `to` are module specifiers as the desktop writes them (`@/session-store`,
// `@/app/thread-navigation`). An import of `from` by a relative path is matched too. In each file under
// apps/desktop/src and apps/desktop/tests, the named imports in `names` (aliases kept, `type` imports
// included) leave the `from` import, which is removed when nothing is left in it, and join an import of
// `to`, added after it when the file has none, written in the file's own quotes and semicolons. The
// module `to` itself is left alone. Prints each file it changed.
//
// Reads through a namespace (`import * as ss`, or `const ss = await import(...)` as the replay scenario
// does) are not rewritten: a file with one that mentions a moved name is listed, to fix by hand.

import { Node, Project, SyntaxKind, type SourceFile } from 'ts-morph'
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

/** A namespace or dynamic import of `from` in a file that mentions one of the moved names. */
function namespaceRead(file: SourceFile): boolean {
  const namespace = file.getImportDeclarations().some((d) => d.getNamespaceImport() && target(file, d.getModuleSpecifierValue()) === fromPath)
  const dynamic = file.getDescendantsOfKind(SyntaxKind.CallExpression).some((call) => {
    const [arg] = call.getArguments()
    return call.getExpression().getKind() === SyntaxKind.ImportKeyword && arg !== undefined && Node.isStringLiteral(arg) && withoutExt(target(file, arg.getLiteralValue()) ?? '') === fromPath
  })
  if (!namespace && !dynamic) return false
  return file.getDescendantsOfKind(SyntaxKind.PropertyAccessExpression).some((p) => names.has(p.getName()))
}

const byHand: string[] = []
for (const file of project.getSourceFiles()) {
  if (withoutExt(resolve(file.getFilePath())) === toPath) continue
  if (namespaceRead(file)) byHand.push(relative(ROOT, file.getFilePath()))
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
    const quote = source.getModuleSpecifier().getText()[0]
    const semi = source.getText().trimEnd().endsWith(';') ? ';' : ''
    const named = specs.map((s) => `${s.isTypeOnly ? 'type ' : ''}${s.name}${s.alias ? ` as ${s.alias}` : ''}`).join(', ')
    file.insertStatements(source.getChildIndex() + 1, `import { ${named} } from ${quote}${to}${quote}${semi}`)
  }
  if (source.getNamedImports().length === 0 && !source.getDefaultImport() && !source.getNamespaceImport()) source.remove()
  console.log(relative(ROOT, file.getFilePath()))
}

await project.save()
for (const path of byHand) console.log(`${path}: reads ${from} through a namespace or dynamic import; fix by hand`)

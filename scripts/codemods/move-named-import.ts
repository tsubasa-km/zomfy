#!/usr/bin/env bun
// Codemod for Move Function steps (docs/refactor/plan/threads-store.md): after a function moved to
// another module, points every importer at its new home.
//
//   bun scripts/codemods/move-named-import.ts <name> <from> <to> <file>...   paths relative to the repo root
//
// <from> and <to> are module specifiers as written in imports (e.g. @/session-store, @/features/threads).
// In each file it removes <name> from the import of <from> (and the whole declaration when nothing is
// left), and adds it to the import of <to>, creating that import after the <from> one when there is
// none. A namespace import of <from> (`import * as ss`) is listed, not rewritten.

import { Project } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const [name, from, to, ...files] = process.argv.slice(2)
if (!name || !from || !to || files.length === 0) {
  console.error('usage: bun scripts/codemods/move-named-import.ts <name> <from> <to> <file>...')
  process.exit(1)
}

function importText(fromSpecifier: string, fromText: string, isType: boolean | undefined, alias: string | undefined): string {
  const quote = fromSpecifier[0]
  const semi = fromText.trimEnd().endsWith(';') ? ';' : ''
  return `import { ${isType ? 'type ' : ''}${name}${alias ? ` as ${alias}` : ''} } from ${quote}${to}${quote}${semi}`
}

const project = new Project({ tsConfigFilePath: join(ROOT, 'apps/desktop/tsconfig.json'), skipAddingFilesFromTsConfig: true })
for (const path of files) {
  const file = project.addSourceFileAtPath(join(ROOT, path))
  const source = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === from)
  if (source?.getNamespaceImport()) console.log(`${path}: namespace import of ${from}, fix by hand`)
  const spec = source?.getNamedImports().find((n) => n.getName() === name)
  if (!source || !spec) {
    console.log(`${path}: no named import of ${name} from ${from}`)
    continue
  }
  const alias = spec.getAliasNode()?.getText()
  const isType = spec.isTypeOnly()
  spec.remove()
  const target = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === to && !d.isTypeOnly())
  const entry = { name, ...(alias ? { alias } : {}), ...(isType ? { isTypeOnly: true } : {}) }
  if (target) target.addNamedImport(entry)
  if (source.getNamedImports().length === 0 && !source.getDefaultImport()) {
    if (target) source.remove()
    else source.replaceWithText(importText(source.getModuleSpecifier().getText(), source.getText(), entry.isTypeOnly, alias))
  } else if (!target) {
    // Written as the file writes its imports (quotes, semicolons), after the one it came from.
    file.insertText(source.getEnd(), `
${importText(source.getModuleSpecifier().getText(), source.getText(), entry.isTypeOnly, alias)}`)
  }
  console.log(`${path}: ${name} now from ${to}`)
}
await project.save()

#!/usr/bin/env bun
// Codemod for rename steps R2 and R3 (docs/refactor/plan/thread-place.md, "Codemod and order"): a
// package's own meaning-1 names (the rename table, scripts/codemods/workspace-rename-table.json) get the
// table's new name, with every reference, through the language service.
//
//   bun scripts/codemods/rename-own-names.ts <daemon|desktop> [--only <path prefix>] [--skip <file:line>,...]
//       renames locals, parameters, functions, classes and types declared in the package (or under the prefix)
//   ... --members          lists the members (properties, methods) still to rename
//   ... --rename-members   renames the members declared in types and classes (object literals follow them)
//
// `--skip` leaves the declarations at those lines alone (names another lane renames: R3 leaves the pane
// lane's layout-key spots). Only declarations in the package are renamed, so names other code declares
// (the protocol's, a library's) never change here. A declaration is left alone, and printed, when its new name is already
// written anywhere it could clash: in the function around a local or parameter, or in any file that uses
// a module-level one. Those, and the members, are renamed one by one after a look.

import { Node, Project, type Identifier, type SourceFile } from 'ts-morph'
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const PACKAGES = {
  daemon: { dir: 'packages/daemon/', tsconfig: 'packages/daemon/tsconfig.json', extra: [] as string[] },
  desktop: { dir: 'apps/desktop/', tsconfig: 'apps/desktop/tsconfig.json', extra: ['apps/desktop/tests/**/*.ts'] }
}
const pkg = PACKAGES[process.argv[2] as keyof typeof PACKAGES]
if (!pkg) throw new Error('usage: rename-own-names.ts <daemon|desktop> [--only <prefix>] [--skip <file:line>,...] [--members | --rename-members]')
const DIR = pkg.dir
const option = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const ONLY = option('--only') ?? DIR
const SKIP = new Set((option('--skip') ?? '').split(',').filter(Boolean))

interface Row {
  old: string
  where: string
  meaning: number
  new: string
}
const rows = (JSON.parse(readFileSync(join(import.meta.dir, 'workspace-rename-table.json'), 'utf8')) as { identifiers: Row[] }).identifiers
const applies = (row: Row) => row.meaning === 1 && (row.where === 'all' || row.where === 'everywhere else' || row.where.includes(DIR.slice(0, -1)))
const NEW_NAME = new Map(rows.filter(applies).map((row) => [row.old, row.new]))

const project = new Project({ tsConfigFilePath: join(ROOT, pkg.tsconfig) })
for (const glob of pkg.extra) project.addSourceFilesAtPaths(join(ROOT, glob))
const pathOf = (sf: SourceFile) => relative(ROOT, sf.getFilePath()).replace(/\\/g, '/')
const daemonFiles = () => project.getSourceFiles().filter((sf) => pathOf(sf).startsWith(ONLY) && !pathOf(sf).includes('node_modules/'))
const skipped = (id: Identifier) => SKIP.has(`${pathOf(id.getSourceFile())}:${id.getStartLineNumber()}`)

type Renamable = Node & { rename(name: string, options?: object): unknown }

/** A declaration that is not a member: what this pass renames. */
function isLocalOrModuleDeclaration(node: Node): boolean {
  return (
    Node.isVariableDeclaration(node) ||
    Node.isParameterDeclaration(node) ||
    Node.isFunctionDeclaration(node) ||
    Node.isClassDeclaration(node) ||
    Node.isInterfaceDeclaration(node) ||
    Node.isTypeAliasDeclaration(node) ||
    Node.isEnumDeclaration(node) ||
    (Node.isBindingElement(node) && !node.getPropertyNameNode())
  )
}

const isMember = (node: Node) =>
  Node.isPropertySignature(node) ||
  Node.isMethodSignature(node) ||
  Node.isPropertyDeclaration(node) ||
  Node.isMethodDeclaration(node) ||
  Node.isPropertyAssignment(node) ||
  Node.isShorthandPropertyAssignment(node) ||
  Node.isGetAccessorDeclaration(node) ||
  Node.isSetAccessorDeclaration(node)

/** The declaration `id` names, when it is one this codemod looks at. */
function declarationOf(id: Identifier): Node | undefined {
  const parent = id.getParent()
  const named = parent as Node & { getNameNode?: () => Node | undefined }
  if (typeof named.getNameNode !== 'function' || named.getNameNode() !== id) return undefined
  return parent
}

/** Where a clash with `to` could happen: the function around a local, or every file using a module-level one. */
function clashScopes(decl: Node): Node[] {
  const sf = decl.getSourceFile()
  const isModuleLevel =
    decl.getParent() === sf ||
    (Node.isVariableDeclaration(decl) && decl.getVariableStatement()?.getParent() === sf)
  if (!isModuleLevel) {
    const scope = decl.getFirstAncestor((a) => Node.isFunctionLikeDeclaration(a) || Node.isClassDeclaration(a)) ?? sf
    // A parameter's scope is its own function; a local's the function it sits in.
    return [Node.isParameterDeclaration(decl) ? (decl.getParent() ?? scope) : scope]
  }
  const files = new Set<SourceFile>([sf])
  for (const ref of (decl as Renamable & { findReferencesAsNodes(): Node[] }).findReferencesAsNodes()) files.add(ref.getSourceFile())
  return [...files]
}

/** A use of `id` as a name in scope (a variable, a type), not as a member's name (`x.folderId`, `{ folderId: 1 }`). */
function isScopeName(id: Node): boolean {
  const parent = id.getParent()
  if (!parent) return true
  if (Node.isPropertyAccessExpression(parent) && parent.getNameNode() === id) return false
  if (Node.isQualifiedName(parent) && parent.getRight() === id) return false
  if (Node.isBindingElement(parent) && parent.getPropertyNameNode() === id) return false
  if ((Node.isPropertyAssignment(parent) || Node.isPropertySignature(parent) || Node.isMethodSignature(parent) || Node.isMethodDeclaration(parent) || Node.isPropertyDeclaration(parent)) && parent.getNameNode() === id) return false
  return true
}

const writes = (scope: Node, name: string) => scope.getDescendantsOfKind(80 /* SyntaxKind.Identifier */).some((i) => i.getText() === name && isScopeName(i))

if (process.argv.includes('--members')) {
  const out = new Map<string, Set<string>>()
  for (const sf of daemonFiles()) {
    for (const id of sf.getDescendantsOfKind(80) as Identifier[]) {
      const to = NEW_NAME.get(id.getText())
      const decl = to && !skipped(id) ? declarationOf(id) : undefined
      if (decl && isMember(decl)) {
        const key = `${id.getText()} -> ${to}`
        if (!out.has(key)) out.set(key, new Set())
        out.get(key)!.add(`${pathOf(sf)}:${id.getStartLineNumber()} (${decl.getKindName()})`)
      }
    }
  }
  for (const [key, places] of out) console.log(`${key}\n  ${[...places].join('\n  ')}`)
  process.exit(0)
}

// --rename-members: the members declared in a type or class (not object literals, which follow them), in
// every daemon file but the ones named after `--except`, which keep their names for a look.
if (process.argv.includes('--rename-members')) {
  const except = new Set(process.argv.slice(process.argv.indexOf('--except') + 1).filter(() => process.argv.includes('--except')))
  const isDeclaredMember = (node: Node) => isMember(node) && !Node.isPropertyAssignment(node) && !Node.isShorthandPropertyAssignment(node)
  let count = 0
  for (;;) {
    let next: { decl: Renamable; to: string } | null = null
    search: for (const sf of daemonFiles()) {
      if (except.has(pathOf(sf))) continue
      for (const id of sf.getDescendantsOfKind(80) as Identifier[]) {
        const to = NEW_NAME.get(id.getText())
        const decl = to && !skipped(id) ? declarationOf(id) : undefined
        if (to && decl && isDeclaredMember(decl)) {
          next = { decl: decl as Renamable, to }
          break search
        }
      }
    }
    if (!next) break
    next.decl.rename(next.to, { usePrefixAndSuffixText: true })
    count++
  }
  const changedFiles = project.getSourceFiles().filter((sf) => pathOf(sf).startsWith(DIR) && !sf.isSaved())
  for (const sf of changedFiles) sf.saveSync()
  console.log(`${count} members renamed, ${changedFiles.length} files changed`)
  process.exit(0)
}

const left = new Set<string>()
let renamed = 0
// A rename makes no new candidates, so each search starts at the file the last one stopped in.
let from = 0
for (;;) {
  let next: { decl: Renamable; to: string; key: string } | null = null
  const files = daemonFiles()
  search: for (; from < files.length; from++) {
    const sf = files[from]!
    for (const id of sf.getDescendantsOfKind(80) as Identifier[]) {
      const to = NEW_NAME.get(id.getText())
      if (!to || skipped(id)) continue
      const decl = declarationOf(id)
      if (!decl || !isLocalOrModuleDeclaration(decl)) continue
      const key = `${pathOf(sf)}:${id.getStartLineNumber()} ${id.getText()} -> ${to}`
      if (left.has(key)) continue
      if (clashScopes(decl).some((scope) => writes(scope, to))) {
        left.add(key)
        continue
      }
      next = { decl: decl as Renamable, to, key }
      break search
    }
  }
  if (!next) break
  next.decl.rename(next.to, { usePrefixAndSuffixText: true })
  renamed++
}

const changed = project.getSourceFiles().filter((sf) => pathOf(sf).startsWith(DIR) && !sf.isSaved())
for (const sf of changed) sf.saveSync()
console.log(`${renamed} declarations renamed, ${changed.length} files changed; left for a look (the new name is already written there):`)
for (const key of left) console.log(`  ${key}`)

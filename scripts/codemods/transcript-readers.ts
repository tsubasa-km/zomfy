#!/usr/bin/env bun
// Codemod for plan step L6 (docs/refactor/plan/threads-store.md): moves imperative readers of a thread's
// transcript from the Session object onto the threads feature's read API.
//
//   bun scripts/codemods/transcript-readers.ts <file>...    paths relative to the repo root
//
// With the type checker (apps/desktop/tsconfig.json), it rewrites, where `x` has session-store's
// `Session` type and is a plain name or property chain:
//   x.items    ->  getTranscript(x.id)
//   x.loaded   ->  isTranscriptLoaded(x.id)
// and imports what it used from '@/features/threads'.
//
// It leaves alone, and lists for a hand fix:
// - reads directly in the body of a React component or hook (a function named Capitalized or use*):
//   those must subscribe (useTranscript, useTranscriptWith, useTranscriptLoaded), not read once;
// - optional reads (`x?.items`) and reads on anything but a name or property chain.
// It never touches reads inside an updateSession(...) call: those are the write side (L7).
// Review what it rewrote in exported pure helpers that take a Session (and their tests): there a
// global read replaces the argument's transcript; pass the transcript or a lookup in instead.

import { Node, Project, SyntaxKind, type PropertyAccessExpression, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const API = '@/features/threads'

function isSession(node: Node): boolean {
  const type = node.getType()
  const candidates = type.isUnion() ? type.getUnionTypes() : [type]
  return candidates.some((t) => {
    const symbol = t.getSymbol() ?? t.getAliasSymbol()
    if (!symbol || symbol.getName() !== 'Session') return false
    return symbol.getDeclarations().some((d) => d.getSourceFile().getFilePath().replace(/\\/g, '/').endsWith('/src/session-store.ts'))
  })
}

/** The nearest enclosing named function: a declaration, or an arrow / function expression bound to a name. */
function enclosingFunctionName(node: Node): string | null {
  for (let n: Node | undefined = node.getParent(); n; n = n.getParent()) {
    if (Node.isFunctionDeclaration(n)) return n.getName() ?? null
    if (Node.isArrowFunction(n) || Node.isFunctionExpression(n)) {
      const parent = n.getParent()
      if (Node.isVariableDeclaration(parent)) return parent.getName()
      // An inline callback: keep walking out to the function it runs in.
      continue
    }
    if (Node.isMethodDeclaration(n)) return n.getName()
  }
  return null
}

function insideUpdateSession(node: Node): boolean {
  return node.getAncestors().some((a) => Node.isCallExpression(a) && a.getExpression().getText() === 'updateSession')
}

function isPlainChain(node: Node): boolean {
  if (Node.isIdentifier(node)) return true
  return Node.isPropertyAccessExpression(node) && !node.hasQuestionDotToken() && isPlainChain(node.getExpression())
}

function rewrite(file: SourceFile, rel: string): { used: Set<string>; left: string[] } {
  const used = new Set<string>()
  const left: string[] = []
  const reads = file
    .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter((p) => (p.getName() === 'items' || p.getName() === 'loaded') && isSession(p.getExpression()))
  const todo: { read: PropertyAccessExpression; text: string }[] = []
  for (const read of reads) {
    if (insideUpdateSession(read)) continue
    const target = read.getExpression()
    const where = `${rel}:${read.getStartLineNumber()}: ${read.getText().slice(0, 50)}`
    const fn = enclosingFunctionName(read)
    if (fn && /^([A-Z]|use[A-Z])/.test(fn)) {
      left.push(`${where}  (in ${fn}: subscribe with a hook)`)
      continue
    }
    if (read.hasQuestionDotToken() || !isPlainChain(target)) {
      left.push(`${where}  (optional or computed)`)
      continue
    }
    const name = read.getName() === 'items' ? 'getTranscript' : 'isTranscriptLoaded'
    todo.push({ read, text: `${name}(${target.getText()}.id)` })
    used.add(name)
  }
  for (const { read, text } of todo.reverse()) read.replaceWithText(text)
  if (used.size > 0) {
    const api = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === API)
    const missing = [...used].filter((n) => !api?.getNamedImports().some((i) => i.getName() === n)).sort()
    if (api) for (const n of missing) api.addNamedImport(n)
    else if (missing.length > 0) {
      const anchor = file.getImportDeclarations().at(-1)
      const line = `import { ${missing.join(', ')} } from '${API}'\n`
      file.insertText(anchor ? anchor.getEnd() + 1 : 0, line)
    }
  }
  return { used, left }
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) throw new Error('usage: bun scripts/codemods/transcript-readers.ts <file>...')
  const project = new Project({ tsConfigFilePath: join(ROOT, 'apps/desktop/tsconfig.json') })
  let changed = 0
  const left: string[] = []
  for (const path of files) {
    const file = project.getSourceFileOrThrow(join(ROOT, path))
    const before = file.getFullText()
    left.push(...rewrite(file, path).left)
    if (file.getFullText() !== before) changed++
  }
  project.saveSync()
  console.log(`transcript-readers: rewrote ${changed} of ${files.length} files.`)
  if (left.length > 0) {
    console.log('\nLeft for a hand fix:')
    for (const l of left) console.log(`  ${l}`)
  }
}

if (import.meta.main) main()

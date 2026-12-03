#!/usr/bin/env bun
// Codemod for plan steps L5a-L5c (docs/refactor/plan/threads-store.md): moves readers of the thread list
// from session-store onto the threads feature's read API (features/threads, Branch by Abstraction step 2).
//
//   bun scripts/codemods/threads-readers.ts <file>...    paths relative to the repo root
//
// Rewrites, in each file:
//   getState().sessions.find((x) => x.id === id)   ->  getThread(id)      (also `id === x.id`)
//   getState().sessions                            ->  getThreads()
//   useStore((s) => <only s.sessions inside>)      ->  useThreads((threads) => <same, with threads>)
// then imports what it used from '@/features/threads' and drops getState / useStore from the
// session-store import when nothing else uses them.
//
// It leaves alone, and lists, every other `.sessions` read: a `getState()` result kept in a variable
// (`state.sessions`) reads a snapshot, and moving it to a live read could change behaviour, so those are
// fixed by hand and named in the commit. It never touches `.items` or `.loaded` (L6).

import { Node, Project, SyntaxKind, type CallExpression, type ImportDeclaration, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const API = '@/features/threads'

function isSessionStore(specifier: string): boolean {
  return /(^|\/)session-store(\.ts)?$/.test(specifier) && (specifier.startsWith('@/') || specifier.startsWith('.'))
}

function sessionStoreImport(file: SourceFile): ImportDeclaration | undefined {
  return file.getImportDeclarations().find((d) => isSessionStore(d.getModuleSpecifierValue()))
}

/** The local name a named import from session-store has in this file, if any. */
function localName(decl: ImportDeclaration | undefined, name: string): string | null {
  const spec = decl?.getNamedImports().find((n) => n.getName() === name)
  return spec ? (spec.getAliasNode()?.getText() ?? name) : null
}

/** `(x) => x.id === expr` or `(x) => expr === x.id`: the expr's text, else null. */
function idMatch(call: CallExpression): string | null {
  const [arg] = call.getArguments()
  if (call.getArguments().length !== 1 || !arg || !Node.isArrowFunction(arg)) return null
  const [param] = arg.getParameters()
  const body = arg.getBody()
  if (arg.getParameters().length !== 1 || !param || !Node.isBinaryExpression(body)) return null
  if (body.getOperatorToken().getKind() !== SyntaxKind.EqualsEqualsEqualsToken) return null
  const name = param.getName()
  const isId = (n: Node) => Node.isPropertyAccessExpression(n) && n.getName() === 'id' && n.getExpression().getText() === name
  const left = body.getLeft()
  const right = body.getRight()
  const other = isId(left) ? right : isId(right) ? left : null
  if (!other) return null
  // The compared value must not mention the arrow's parameter.
  if (other.getDescendantsOfKind(SyntaxKind.Identifier).some((i) => i.getText() === name) || other.getText() === name) return null
  return other.getText()
}

function rewrite(file: SourceFile): { used: Set<string>; left: string[] } {
  const used = new Set<string>()
  const decl = sessionStoreImport(file)
  const getState = localName(decl, 'getState')
  const useStore = localName(decl, 'useStore')

  // getState().sessions[.find(by id)]
  if (getState) {
    const reads = file
      .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
      .filter((p) => p.getName() === 'sessions')
      .filter((p) => {
        const e = p.getExpression()
        return Node.isCallExpression(e) && e.getExpression().getText() === getState && e.getArguments().length === 0
      })
    // Innermost last, so replacing one never invalidates another.
    for (const read of reads.reverse()) {
      const parent = read.getParent()
      const call = parent?.getParent()
      if (Node.isPropertyAccessExpression(parent) && parent.getName() === 'find' && Node.isCallExpression(call) && call.getExpression() === parent) {
        const id = idMatch(call)
        if (id !== null) {
          call.replaceWithText(`getThread(${id})`)
          used.add('getThread')
          continue
        }
      }
      read.replaceWithText('getThreads()')
      used.add('getThreads')
    }
  }

  // useStore((s) => ... s.sessions ...)
  if (useStore) {
    for (const call of file.getDescendantsOfKind(SyntaxKind.CallExpression).reverse()) {
      if (call.wasForgotten() || call.getExpression().getText() !== useStore) continue
      const [arg] = call.getArguments()
      if (call.getArguments().length !== 1 || !arg || !Node.isArrowFunction(arg) || arg.getParameters().length !== 1) continue
      const param = arg.getParameters()[0]!.getName()
      const refs = arg.getBody().getDescendantsOfKind(SyntaxKind.Identifier).filter((i) => i.getText() === param)
      const asSessions = refs.filter((i) => {
        const p = i.getParent()
        return Node.isPropertyAccessExpression(p) && p.getExpression() === i && p.getName() === 'sessions'
      })
      if (refs.length === 0 || asSessions.length !== refs.length) continue
      for (const ref of asSessions.reverse()) ref.getParentOrThrow().replaceWithText('threads')
      arg.getParameters()[0]!.rename('threads')
      call.getExpression().replaceWithText('useThreads')
      used.add('useThreads')
    }
  }

  if (used.size > 0) {
    const api = file.getImportDeclarations().find((d) => d.getModuleSpecifierValue() === API)
    const missing = [...used].filter((n) => !api?.getNamedImports().some((i) => i.getName() === n)).sort()
    if (api) for (const n of missing) api.addNamedImport(n)
    else if (missing.length > 0) {
      const anchor = decl ?? file.getImportDeclarations().at(-1)
      const line = `import { ${missing.join(', ')} } from '${API}'\n`
      if (anchor) file.insertText(anchor.getEnd() + 1, line)
      else file.insertText(0, line)
    }
    // Drop getState / useStore from the session-store import when nothing uses them any more.
    const store = sessionStoreImport(file)
    for (const name of ['getState', 'useStore']) {
      const spec = store?.getNamedImports().find((n) => n.getName() === name)
      if (!spec) continue
      const local = spec.getAliasNode()?.getText() ?? name
      const stillUsed = file
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .some((i) => i.getText() === local && !i.getFirstAncestorByKind(SyntaxKind.ImportDeclaration))
      if (!stillUsed) spec.remove()
    }
    if (store && store.getNamedImports().length === 0 && !store.getDefaultImport() && !store.getNamespaceImport()) store.remove()
  }

  const left = file
    .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter((p) => p.getName() === 'sessions')
    .map((p) => `${file.getFilePath().replace(/\\/g, '/').replace(ROOT.replace(/\\/g, '/') + '/', '')}:${p.getStartLineNumber()}: ${p.getText().slice(0, 60)}`)
  return { used, left }
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) throw new Error('usage: bun scripts/codemods/threads-readers.ts <file>...')
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true })
  let changed = 0
  const left: string[] = []
  for (const path of files) {
    const file = project.addSourceFileAtPath(join(ROOT, path))
    const before = file.getFullText()
    const result = rewrite(file)
    left.push(...result.left)
    if (file.getFullText() !== before) changed++
  }
  project.saveSync()
  console.log(`threads-readers: rewrote ${changed} of ${files.length} files.`)
  if (left.length > 0) {
    console.log('\nLeft for a hand fix or review (not a getState() read):')
    for (const l of left) console.log(`  ${l}`)
  }
}

if (import.meta.main) main()

#!/usr/bin/env bun
// Codemod for plan step L7 (docs/refactor/plan/threads-store.md): Split Phase of session-store's
// `updateSession(id, change)` into `updateThreadRecord(id, patch)` and `updateTranscript(id, change)`.
//
//   bun scripts/codemods/split-update-session.ts <file>...    paths relative to the repo root
//
// Rewrites, in each file, calls whose change is `(s) => ({ ...s, <properties> })`:
//   only `items: E`                      ->  updateTranscript(id, (items) => E)   (s.items becomes items)
//   no `items`, and `s` not used in them ->  updateThreadRecord(id, { <properties> })
// then fixes the session-store import. Every other call (a block body, a property reading `s`, record
// and transcript in one call) is listed and split by hand, in one `batchUpdates` when it writes both.

import { Node, Project, SyntaxKind, type ArrowFunction, type CallExpression, type SourceFile } from 'ts-morph'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')

function isSessionStore(specifier: string): boolean {
  return /(^|\/)session-store(\.ts)?$/.test(specifier) && (specifier.startsWith('@/') || specifier.startsWith('.'))
}

/** The `{ ...s, a, b }` object an arrow returns, and its parameter name; null for any other shape. */
function spreadChange(arrow: ArrowFunction): { param: string; props: Node[] } | null {
  const [param] = arrow.getParameters()
  if (!param || arrow.getParameters().length !== 1) return null
  let body: Node = arrow.getBody()
  while (Node.isParenthesizedExpression(body)) body = body.getExpression()
  if (!Node.isObjectLiteralExpression(body)) return null
  const [first, ...rest] = body.getProperties()
  const name = param.getName()
  if (!first || !Node.isSpreadAssignment(first) || first.getExpression().getText() !== name) return null
  return { param: name, props: rest }
}

function usesIdentifier(node: Node, name: string): boolean {
  return node.getDescendantsOfKind(SyntaxKind.Identifier).some((id) => id.getText() === name)
}

/** Whether `items: E` reads `s` only as `s.items` and no other `items` the new parameter would shadow. */
function readsOnlyItems(prop: Node, param: string): boolean {
  if (!Node.isPropertyAssignment(prop) || prop.getName() !== 'items') return false
  const value = prop.getInitializerOrThrow()
  const ids = value.getDescendantsOfKind(SyntaxKind.Identifier)
  // Every `s` must be read as `s.items`.
  const onlyItems = ids
    .filter((id) => id.getText() === param)
    .every((id) => {
      const parent = id.getParent()
      return Node.isPropertyAccessExpression(parent) && parent.getExpression() === id && parent.getName() === 'items'
    })
  // Any other `items` must be a property name (`x.items`), or the new parameter would shadow it.
  const shadowed = ids.some((id) => {
    if (id.getText() !== 'items') return false
    const parent = id.getParent()
    return !(Node.isPropertyAccessExpression(parent) && parent.getNameNode() === id)
  })
  return onlyItems && !shadowed
}

type Edit = { start: number; end: number; text: string }

/** Indentation of the line `pos` is on. */
function indentAt(text: string, pos: number): number {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1
  return /^ */.exec(text.slice(lineStart))![0].length
}

/** `node`'s text with its continuation lines shifted left by `by` columns. */
function dedented(node: Node, by: number): string {
  const [first, ...rest] = node.getText().split('\n')
  return [first, ...rest.map((line) => line.slice(Math.min(by, /^ */.exec(line)![0].length)))].join('\n')
}

function rewrite(file: SourceFile): { edits: Edit[]; record: number; transcript: number; left: string[] } {
  const text = file.getFullText()
  const edits: Edit[] = []
  let record = 0
  let transcript = 0
  const left: string[] = []
  const calls = file.getDescendantsOfKind(SyntaxKind.CallExpression).filter((c) => c.getExpression().getText() === 'updateSession')
  for (const call of calls as CallExpression[]) {
    const [id, change] = call.getArguments()
    const shape = change && Node.isArrowFunction(change) ? spreadChange(change) : null
    const where = `${file.getBaseName()}:${call.getStartLineNumber()}`
    if (!id || !shape) {
      left.push(`${where} (shape)`)
      continue
    }
    const shift = (n: Node) => indentAt(text, n.getStart()) - indentAt(text, call.getStart())
    const items = shape.props.filter((p) => Node.isPropertyAssignment(p) && p.getName() === 'items')
    if (items.length === 1 && shape.props.length === 1) {
      const prop = items[0]!
      if (!Node.isPropertyAssignment(prop) || !readsOnlyItems(prop, shape.param)) {
        left.push(`${where} (items reads more than s.items)`)
        continue
      }
      const body = dedented(prop.getInitializerOrThrow(), shift(prop)).replace(new RegExp(`\\b${shape.param}\\.items\\b`, 'g'), 'items')
      edits.push({ start: call.getStart(), end: call.getEnd(), text: `updateTranscript(${id.getText()}, (items) => ${body})` })
      transcript++
      continue
    }
    if (items.length === 0 && !shape.props.some((p) => usesIdentifier(p, shape.param))) {
      const props = shape.props.map((p) => dedented(p, shift(p))).join(', ')
      edits.push({ start: call.getStart(), end: call.getEnd(), text: `updateThreadRecord(${id.getText()}, { ${props} })` })
      record++
      continue
    }
    left.push(`${where} (record and transcript, or reads s)`)
  }
  return { edits, record, transcript, left }
}

/** Replaces the `updateSession` import with the writers the file now calls, in the same place. */
function importEdit(file: SourceFile, edits: Edit[]): Edit | null {
  const decl = file.getImportDeclarations().find((d) => isSessionStore(d.getModuleSpecifierValue()))
  const spec = decl?.getNamedImports().find((n) => n.getName() === 'updateSession')
  if (!spec) return null
  const written = edits.map((e) => e.text)
  const names = ['updateThreadRecord', 'updateTranscript'].filter((n) => written.some((t) => t.startsWith(`${n}(`)))
  const stillUsed = file
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .some((c) => c.getExpression().getText() === 'updateSession' && !edits.some((e) => e.start === c.getStart()))
  if (stillUsed) names.unshift('updateSession')
  const text = file.getFullText()
  const separator = /\s*$/.exec(text.slice(0, spec.getStart()))![0] || ' '
  return { start: spec.getStart(), end: spec.getEnd(), text: names.join(`,${separator}`) }
}

const files = process.argv.slice(2)
if (files.length === 0) {
  console.error('usage: bun scripts/codemods/split-update-session.ts <file>...')
  process.exit(1)
}
const project = new Project({ tsConfigFilePath: join(ROOT, 'apps/desktop/tsconfig.json'), skipAddingFilesFromTsConfig: true })
for (const path of files) {
  const file = project.addSourceFileAtPath(join(ROOT, path))
  const { edits, record, transcript, left } = rewrite(file)
  const imp = importEdit(file, edits)
  let text = file.getFullText()
  for (const e of [...edits, ...(imp ? [imp] : [])].sort((a, b) => b.start - a.start)) {
    text = text.slice(0, e.start) + e.text + text.slice(e.end)
  }
  await Bun.write(join(ROOT, path), text)
  console.log(`${path}: ${record} record, ${transcript} transcript`)
  for (const l of left) console.log(`  by hand: ${l}`)
}

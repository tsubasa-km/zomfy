#!/usr/bin/env bun
// R10, the file size budget of the refactor (docs/refactor/rules.md, docs/refactor/to-be/design.md
// section 6): a new file may have at most 400 lines in apps/desktop/src/components (UI) and 600 lines
// elsewhere; a file that is already over its budget may not grow.
//
//   bun scripts/arch/size-budget.ts            check; exit 1 on a breach
//   bun scripts/arch/size-budget.ts --update   rewrite the baseline (after shrinking or splitting files); it only goes down
//
// The baseline, scripts/arch/baseline/size-budget.json, records the line count of every file over its
// budget when the rule started; it only goes down. The only other way past the budget is an entry in
// scripts/arch/baseline/size-exceptions.json ({ file, maxLines, decision, reason }) that names an accepted
// decision (docs/decisions/refactor-rule-tightening.md, item 6). A folder is left out of the budget only
// through an entry in the same file's exemptPaths ({ path, decision, reason }) naming an accepted decision.
// Tests, fixtures and .d.ts files are not source and are not counted.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { CRUISE_ROOTS } from './rules.ts'
import { branchRenames, followSizesToTree, sizeRaises } from './ratchet.ts'
import { decisionProblem } from './decisions.ts'

const ROOT = join(import.meta.dir, '..', '..')
const BASELINE_FILE = join(ROOT, 'scripts/arch/baseline/size-budget.json')
const EXCEPTIONS_FILE = join(ROOT, 'scripts/arch/baseline/size-exceptions.json')

type SizeException = { file: string; maxLines: number; decision: string; reason: string }
type ExemptPath = { path: string; decision: string; reason: string }

/** The exceptions and exempt folders whose decision is accepted, and a problem for each that is not. */
function readExceptions(): { valid: Map<string, number>; exempt: string[]; problems: string[] } {
  const file = JSON.parse(readFileSync(EXCEPTIONS_FILE, 'utf8')) as { exceptions: SizeException[]; exemptPaths?: ExemptPath[] }
  const valid = new Map<string, number>()
  const exempt: string[] = []
  const problems: string[] = []
  for (const e of file.exceptions) {
    const problem = decisionProblem(e.decision)
    if (problem) problems.push(`size exception for ${e.file} names no accepted decision: ${problem}`)
    else valid.set(e.file, e.maxLines)
  }
  for (const e of file.exemptPaths ?? []) {
    const problem = decisionProblem(e.decision)
    if (problem) problems.push(`exempt path ${e.path} names no accepted decision: ${problem}`)
    else exempt.push(e.path)
  }
  return { valid, exempt, problems }
}
const UI_BUDGET = 400
const OTHER_BUDGET = 600
const SKIP = [/\.(test|spec|scenario|fixture)\.tsx?$/, /\.d\.ts$/]

export function budgetOf(file: string): number {
  return file.startsWith('apps/desktop/src/components/') ? UI_BUDGET : OTHER_BUDGET
}

export function lineCount(text: string): number {
  if (text.length === 0) return 0
  const lines = text.split('\n').length
  return text.endsWith('\n') ? lines - 1 : lines
}

function sourceFiles(dir: string, exempt: string[]): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) {
      if (name !== 'node_modules') out.push(...sourceFiles(rel, exempt))
    } else if (/\.tsx?$/.test(name) && !SKIP.some((re) => re.test(rel)) && !exempt.some((path) => rel.startsWith(path))) {
      out.push(rel)
    }
  }
  return out
}

function main() {
  const update = process.argv.includes('--update')
  const exceptions = readExceptions()
  const sizes = new Map<string, number>()
  for (const root of CRUISE_ROOTS) {
    for (const file of sourceFiles(root, exceptions.exempt)) sizes.set(file, lineCount(readFileSync(join(ROOT, file), 'utf8')))
  }
  const over = [...sizes].filter(([file, lines]) => lines > budgetOf(file)).sort(([a], [b]) => a.localeCompare(b))

  // A file moved, on this branch or before it, keeps its count under its new path (docs/refactor/rules.md).
  const baseline = followSizesToTree(JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Record<string, number>, branchRenames())
  /** Within an accepted exception: the file may be over budget (and over its baseline) up to maxLines. */
  const excepted = (file: string, lines: number) => lines <= (exceptions.valid.get(file) ?? -1)

  if (update) {
    // A file over budget only through its exception stays out of the baseline, or keeps its old count.
    const next = over.flatMap(([file, lines]): [string, number][] => {
      const known = baseline[file]
      if (excepted(file, lines)) return known === undefined ? [] : [[file, Math.min(lines, known)]]
      return [[file, lines]]
    })
    const raises = sizeRaises(baseline, Object.fromEntries(next))
    if (raises.length > 0) {
      for (const r of raises) console.error(`  ${r}`)
      console.error('\nThe size baseline only goes down: split these files instead (docs/refactor/rules.md).')
      process.exit(1)
    }
    writeFileSync(BASELINE_FILE, JSON.stringify(Object.fromEntries(next), null, 2) + '\n')
    console.log(`Size baseline written to ${relative(ROOT, BASELINE_FILE)}: ${next.length} files over budget.`)
    return
  }

  const breaches: string[] = [...exceptions.problems]
  for (const [file, lines] of over) {
    const known = baseline[file]
    if (excepted(file, lines)) continue
    if (known === undefined) {
      breaches.push(`${file}: ${lines} lines, budget ${budgetOf(file)}. Split it before it lands (Extract Module / Extract Component).`)
    } else if (lines > known) {
      breaches.push(`${file}: grew from ${known} to ${lines} lines; it is over its budget of ${budgetOf(file)}, so it may not grow. Move the new code into a new module, or extract something out of this file first.`)
    }
  }
  const shrunk = Object.entries(baseline).filter(([file, known]) => (sizes.get(file) ?? 0) < known).length

  console.log(`Size budget (R10): ${over.length} files over budget, ${Object.keys(baseline).length} in the baseline.`)
  if (shrunk > 0) console.log(`  ${shrunk} baseline file(s) shrank: run \`bun scripts/arch/size-budget.ts --update\` to lock that in.`)
  if (breaches.length > 0) {
    console.error(`\n${breaches.length} size budget breach(es):\n`)
    for (const b of breaches) console.error(`  ${b}`)
    console.error(
      '\nRule R10: docs/refactor/rules.md and docs/decisions/refactor-enforcement.md. Do not split a file at an ' +
        'arbitrary line or squeeze it to fit; an exception needs the person\'s approval and an accepted decision.',
    )
    process.exit(1)
  }
  console.log('No new breaches.')
}

if (import.meta.main) main()

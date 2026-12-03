#!/usr/bin/env bun
// R10, the file size budget of the refactor (docs/refactor/rules.md, docs/refactor/to-be/design.md
// section 6): a new file may have at most 400 lines in apps/desktop/src/components (UI) and 600 lines
// elsewhere; a file that is already over its budget may not grow.
//
//   bun scripts/arch/size-budget.ts            check; exit 1 on a breach
//   bun scripts/arch/size-budget.ts --update   rewrite the baseline (after shrinking or splitting files); it only goes down
//
// The baseline, scripts/arch/baseline/size-budget.json, records the line count of every file over its
// budget today. Tests, fixtures and translation tables (apps/desktop/src/i18n/) are not counted:
// translation tables grow with every feature by design.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { CRUISE_ROOTS } from './rules.ts'
import { sizeRaises } from './ratchet.ts'

const ROOT = join(import.meta.dir, '..', '..')
const BASELINE_FILE = join(ROOT, 'scripts/arch/baseline/size-budget.json')
const UI_BUDGET = 400
const OTHER_BUDGET = 600
const SKIP = [/\.(test|spec|scenario|fixture)\.tsx?$/, /\.d\.ts$/, /^apps\/desktop\/src\/i18n\//]

export function budgetOf(file: string): number {
  return file.startsWith('apps/desktop/src/components/') ? UI_BUDGET : OTHER_BUDGET
}

export function lineCount(text: string): number {
  if (text.length === 0) return 0
  const lines = text.split('\n').length
  return text.endsWith('\n') ? lines - 1 : lines
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) {
      if (name !== 'node_modules') out.push(...sourceFiles(rel))
    } else if (/\.tsx?$/.test(name) && !SKIP.some((re) => re.test(rel))) {
      out.push(rel)
    }
  }
  return out
}

function main() {
  const update = process.argv.includes('--update')
  const sizes = new Map<string, number>()
  for (const root of CRUISE_ROOTS) {
    for (const file of sourceFiles(root)) sizes.set(file, lineCount(readFileSync(join(ROOT, file), 'utf8')))
  }
  const over = [...sizes].filter(([file, lines]) => lines > budgetOf(file)).sort(([a], [b]) => a.localeCompare(b))

  if (update) {
    const committed = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Record<string, number>
    const raises = sizeRaises(committed, Object.fromEntries(over))
    if (raises.length > 0) {
      for (const r of raises) console.error(`  ${r}`)
      console.error('\nThe size baseline only goes down: split these files instead (docs/refactor/rules.md).')
      process.exit(1)
    }
    writeFileSync(BASELINE_FILE, JSON.stringify(Object.fromEntries(over), null, 2) + '\n')
    console.log(`Size baseline written to ${relative(ROOT, BASELINE_FILE)}: ${over.length} files over budget.`)
    return
  }

  const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Record<string, number>
  const breaches: string[] = []
  for (const [file, lines] of over) {
    const known = baseline[file]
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
    console.error('\nRule R10: docs/refactor/rules.md and docs/decisions/refactor-enforcement.md.')
    process.exit(1)
  }
  console.log('No new breaches.')
}

if (import.meta.main) main()

#!/usr/bin/env bun
// Checks the refactor's dependency rules (docs/refactor/rules.md) against a baseline of known violations,
// so only new violations fail.
//
//   bun scripts/arch/rules.ts            check; exit 1 on a new violation or any violation of an "error" rule
//   bun scripts/arch/rules.ts --update   rewrite the baseline from today's code (after fixing violations)
//
// Module rules come from .dependency-cruiser.cjs; rules about identifiers and syntax from
// scripts/arch/source-rules.ts; rules that need types from scripts/arch/type-rules.ts.
//
// The baseline is scripts/arch/baseline/dependency-rules.json: per rule, its severity and the sorted list
// of known violations ("from -> to" for module rules, "path" or "path: detail" for source rules). It only
// goes down: --update refuses to add an entry that scripts/arch/baseline/approvals.json does not allow,
// and scripts/arch/ratchet.ts compares it with development's. Paths into bun's
// package store are normalized ("node_modules/.bun/<pkg>@<version>+<hash>/node_modules/" ->
// "node_modules/"), so a dependency upgrade does not turn known violations into new ones.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createRequire } from 'node:module'
import { SOURCE_RULES, parse, type Severity } from './source-rules.ts'
import { TYPE_RULES, typeRuleKeys } from './type-rules.ts'
import { branchRenames, followRulesToTree, readApprovals, readRulesBaseline, unapprovedRaises, type RulesBaseline } from './ratchet.ts'

const ROOT = join(import.meta.dir, '..', '..')
const BASELINE_FILE = join(ROOT, 'scripts/arch/baseline/dependency-rules.json')
const DOCS = 'docs/refactor/rules.md'

/** The source folders the rules check. */
export const CRUISE_ROOTS = [
  'apps/desktop/src',
  'apps/mobile/app',
  'apps/mobile/src',
  'apps/relay/src',
  'packages/daemon/src',
  'packages/protocol/src',
  'packages/relay-contract/src',
]

type Violation = { rule: string; key: string; severity: Severity; message: string }

const TEST_FILE = /\.(test|spec|scenario|fixture)\.tsx?$/

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/node_modules\/\.bun\/[^/]+\/node_modules\//, 'node_modules/')
}

/** Non-test TypeScript sources under `dir`, repo-relative. */
export function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    const stat = statSync(join(ROOT, rel))
    if (stat.isDirectory()) {
      if (name !== 'node_modules') out.push(...sourceFiles(rel))
    } else if (/\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) && !TEST_FILE.test(name)) {
      out.push(rel)
    }
  }
  return out
}

type ModuleRule = { name: string; severity: string; comment?: string }

function loadConfig(): ModuleRule[] {
  const require = createRequire(import.meta.url)
  return (require(join(ROOT, '.dependency-cruiser.cjs')) as { forbidden: ModuleRule[] }).forbidden
}

function moduleViolations(): Violation[] {
  const require = createRequire(import.meta.url)
  const cli = join(require.resolve('dependency-cruiser/package.json'), '..', 'bin', 'dependency-cruiser.mjs')
  const proc = Bun.spawnSync([process.execPath, cli, ...CRUISE_ROOTS, '--config', '.dependency-cruiser.cjs', '--output-type', 'json'], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (proc.exitCode !== 0 && proc.stdout.length === 0) {
    process.stderr.write(proc.stderr)
    throw new Error(`dependency-cruiser exited with ${proc.exitCode}`)
  }
  const result = JSON.parse(proc.stdout.toString()) as {
    summary: { violations: { from: string; to: string; rule: { name: string; severity: string }; cycle?: { name: string }[] }[] }
  }
  const comments = new Map(loadConfig().map((r) => [r.name, r.comment ?? '']))
  return result.summary.violations.map((v) => {
    const key = `${normalize(v.from)} -> ${normalize(v.to)}`
    const cycle = v.cycle ? `\n      cycle: ${[v.from, ...v.cycle.map((c) => c.name)].map(normalize).join(' -> ')}` : ''
    return {
      rule: v.rule.name,
      key,
      severity: v.rule.severity === 'error' ? 'error' : 'warn',
      message: `${key}${cycle}\n      fix: ${comments.get(v.rule.name)}`,
    }
  })
}

function sourceViolations(): Violation[] {
  const out: Violation[] = []
  for (const path of CRUISE_ROOTS.flatMap(sourceFiles)) {
    const rules = SOURCE_RULES.filter((r) => r.applies(path))
    if (rules.length === 0) continue
    const file = parse(path, readFileSync(join(ROOT, path), 'utf8'))
    for (const rule of rules) {
      for (const key of rule.check(file)) {
        out.push({ rule: rule.name, key, severity: rule.severity, message: `${key}\n      fix: ${rule.comment}` })
      }
    }
  }
  return out
}

function typeViolations(): Violation[] {
  const isSource = (path: string) => /\.tsx?$/.test(path) && !/\.d\.ts$/.test(path) && !TEST_FILE.test(path)
  return typeRuleKeys(ROOT, isSource).map(({ rule, key }) => ({
    rule: rule.name,
    key,
    severity: rule.severity,
    message: `${key}
      fix: ${rule.comment}`,
  }))
}

function ruleSeverities(): Map<string, Severity> {
  return new Map<string, Severity>([
    ...loadConfig().map((r): [string, Severity] => [r.name, r.severity === 'error' ? 'error' : 'warn']),
    ...SOURCE_RULES.map((r): [string, Severity] => [r.name, r.severity]),
    ...TYPE_RULES.map((r): [string, Severity] => [r.name, r.severity]),
  ])
}

function main() {
  const started = performance.now()
  const update = process.argv.includes('--update')
  const violations = [...moduleViolations(), ...sourceViolations(), ...typeViolations()]
  const severities = ruleSeverities()
  const names = [...severities.keys()]

  const current: RulesBaseline = {}
  for (const n of names) {
    const keys = violations.filter((v) => v.rule === n).map((v) => v.key)
    current[n] = { severity: severities.get(n)!, entries: [...new Set(keys)].sort() }
  }
  // A file moved, on this branch or before it, keeps its known entries under its new path (docs/refactor/rules.md).
  const baseline = followRulesToTree(readRulesBaseline(readFileSync(BASELINE_FILE, 'utf8')), branchRenames())

  if (update) {
    const errorRules = violations.filter((v) => v.severity === 'error')
    if (errorRules.length > 0) {
      for (const v of errorRules) console.error(`error ${v.rule}: ${v.message}`)
      console.error(`\nRules at severity "error" take no baseline; fix these first.`)
      process.exit(1)
    }
    const raises = unapprovedRaises(baseline, current, readApprovals())
    if (raises.length > 0) {
      for (const r of raises) console.error(`  ${r}`)
      console.error(
        `\nThe baseline only goes down. Fix these instead; raising one needs the person's approval, recorded in ` +
          `scripts/arch/baseline/approvals.json with an accepted decision (${DOCS}).`,
      )
      process.exit(1)
    }
    writeFileSync(BASELINE_FILE, JSON.stringify(current, null, 2) + '\n')
    console.log(`Baseline written to ${relative(ROOT, BASELINE_FILE)}:`)
    for (const n of names) console.log(`  ${current[n]!.entries.length.toString().padStart(4)}  ${n}`)
    return
  }

  const known = new Set(Object.entries(baseline).flatMap(([rule, b]) => b.entries.map((k) => `${rule}|${k}`)))
  const failing = violations.filter((v) => v.severity === 'error' || !known.has(`${v.rule}|${v.key}`))
  const stale = names.filter((n) => baseline[n]?.severity !== current[n]!.severity)

  console.log('Dependency rules (known violations / baseline):')
  for (const n of names) {
    const now = current[n]!.entries.length
    const base = baseline[n]?.entries.length ?? 0
    const note = now < base ? `  (${base - now} fixed: run \`bun run arch:baseline\` to lower the baseline)` : ''
    console.log(`  ${now.toString().padStart(4)} / ${base.toString().padEnd(4)} ${n}${note}`)
  }

  if (stale.length > 0) {
    console.error(`\nThe baseline does not match the rules (missing, or another severity): ${stale.join(', ')}.`)
    console.error('Run `bun run arch:baseline` and commit the result; raising a baseline needs approval (see above).')
  }
  if (failing.length > 0) {
    console.error(`\n${failing.length} new dependency rule violation(s):\n`)
    for (const v of failing) console.error(`  ${v.severity} ${v.rule}: ${v.message}\n`)
    console.error(`Fix them as each message says (rules: ${DOCS}). Do not add them to the baseline.`)
  }
  if (stale.length > 0 || failing.length > 0) process.exit(1)
  console.log(`\nNo new violations (${((performance.now() - started) / 1000).toFixed(1)}s).`)
}

if (import.meta.main) main()

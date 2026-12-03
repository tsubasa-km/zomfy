#!/usr/bin/env bun
// Checks the refactor's dependency rules R1-R9 (docs/refactor/rules.md) against a baseline of known
// violations, so only new violations fail.
//
//   bun scripts/arch/rules.ts            check; exit 1 on a new violation or any violation of an "error" rule
//   bun scripts/arch/rules.ts --update   rewrite the baseline from today's code (after fixing violations)
//
// Module rules come from .dependency-cruiser.cjs. Two rules are about identifiers, not modules, so they
// are checked here by scanning source text: who imports harnessRequest (R6, today) and who touches
// localStorage (R9).
//
// The baseline is scripts/arch/baseline/dependency-rules.json: per rule, the sorted list of known
// violations ("from -> to" for module rules, the file for identifier rules). Paths into bun's package
// store are normalized ("node_modules/.bun/<pkg>@<version>+<hash>/node_modules/" -> "node_modules/"),
// so a dependency upgrade does not turn known violations into new ones.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createRequire } from 'node:module'

const ROOT = join(import.meta.dir, '..', '..')
const BASELINE_FILE = join(ROOT, 'scripts/arch/baseline/dependency-rules.json')
const DOCS = 'docs/refactor/rules.md'

/** The source folders the module rules cruise. */
export const CRUISE_ROOTS = [
  'apps/desktop/src',
  'apps/mobile/app',
  'apps/mobile/src',
  'apps/relay/src',
  'packages/daemon/src',
  'packages/protocol/src',
  'packages/relay-contract/src',
]

type Severity = 'warn' | 'error'
type Violation = { rule: string; key: string; severity: Severity; message: string }
type Baseline = Record<string, string[]>

const TEST_FILE = /\.(test|spec|scenario|fixture)\.tsx?$/
const DECISIONS = 'See docs/refactor/to-be/design.md section 6 and docs/decisions/refactor-enforcement.md.'

/** Identifier rules: a file under `root` matching `matches` violates the rule unless it is in `allowed`. */
const IDENTIFIER_RULES: {
  name: string
  severity: Severity
  comment: string
  root: string
  allowed: RegExp[]
  matches: (source: string) => boolean
}[] = [
  {
    name: 'R6-harnessRequest-only-in-feature-api',
    severity: 'warn',
    comment:
      "R6: only a feature's api/ module (apps/desktop/src/features/*/api/) imports harnessRequest. From a " +
      "component, store or lib, call a typed function in the feature's api/ instead; add one there if it " +
      'is missing. ' + DECISIONS,
    root: 'apps/desktop/src',
    allowed: [/^apps\/desktop\/src\/features\/[^/]+\/api\//, /^apps\/desktop\/src\/daemon\//, /^apps\/desktop\/src\/daemon-connection\.ts$/],
    matches: (source) => {
      for (const m of source.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from/g)) {
        if (/(^|[\s,])harnessRequest(\s|,|$)/.test(m[1]!)) return true
      }
      return false
    },
  },
  {
    name: 'R9-localStorage-only-in-persistence',
    severity: 'warn',
    comment:
      'R9: localStorage is touched only in apps/desktop/src/shared/persistence/. Read and write persisted ' +
      'values through that module (one key list, one migration path) instead of calling localStorage. ' +
      DECISIONS,
    root: 'apps/desktop/src',
    allowed: [/^apps\/desktop\/src\/shared\/persistence\//],
    matches: (source) => /\blocalStorage\b/.test(stripComments(source)),
  },
]

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

function normalize(path: string): string {
  return path.replace(/\\/g, '/').replace(/node_modules\/\.bun\/[^/]+\/node_modules\//, 'node_modules/')
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`
    const stat = statSync(join(ROOT, rel))
    if (stat.isDirectory()) {
      if (name !== 'node_modules') out.push(...sourceFiles(rel))
    } else if (/\.tsx?$/.test(name) && !TEST_FILE.test(name)) {
      out.push(rel)
    }
  }
  return out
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
    summary: {
      violations: { from: string; to: string; rule: { name: string; severity: string }; cycle?: { name: string }[] }[]
      ruleSetUsed: { forbidden: { name: string; comment?: string }[] }
    }
  }
  const comments = new Map(result.summary.ruleSetUsed.forbidden.map((r) => [r.name, r.comment ?? '']))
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

function identifierViolations(): Violation[] {
  const out: Violation[] = []
  for (const rule of IDENTIFIER_RULES) {
    for (const file of sourceFiles(rule.root)) {
      if (rule.allowed.some((re) => re.test(file))) continue
      if (!rule.matches(readFileSync(join(ROOT, file), 'utf8'))) continue
      out.push({ rule: rule.name, key: file, severity: rule.severity, message: `${file}\n      fix: ${rule.comment}` })
    }
  }
  return out
}

function ruleNames(): string[] {
  const require = createRequire(import.meta.url)
  const config = require(join(ROOT, '.dependency-cruiser.cjs')) as { forbidden: { name: string }[] }
  return [...config.forbidden.map((r) => r.name), ...IDENTIFIER_RULES.map((r) => r.name)]
}

function main() {
  const started = performance.now()
  const update = process.argv.includes('--update')
  const violations = [...moduleViolations(), ...identifierViolations()]
  const names = ruleNames()

  const current: Baseline = Object.fromEntries(names.map((n) => [n, [] as string[]]))
  for (const v of violations) current[v.rule]!.push(v.key)
  for (const n of names) current[n] = [...new Set(current[n])].sort()

  if (update) {
    const errorRules = violations.filter((v) => v.severity === 'error')
    if (errorRules.length > 0) {
      for (const v of errorRules) console.error(`error ${v.rule}: ${v.message}`)
      console.error(`\nRules at severity "error" take no baseline; fix these first.`)
      process.exit(1)
    }
    writeFileSync(BASELINE_FILE, JSON.stringify(current, null, 2) + '\n')
    console.log(`Baseline written to ${relative(ROOT, BASELINE_FILE)}:`)
    for (const n of names) console.log(`  ${current[n]!.length.toString().padStart(4)}  ${n}`)
    return
  }

  const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline
  const known = new Set(Object.entries(baseline).flatMap(([rule, keys]) => keys.map((k) => `${rule}|${k}`)))
  const failing = violations.filter((v) => v.severity === 'error' || !known.has(`${v.rule}|${v.key}`))

  console.log('Dependency rules (known violations / baseline):')
  for (const n of names) {
    const now = current[n]!.length
    const base = baseline[n]?.length ?? 0
    const note = now < base ? `  (${base - now} fixed: run \`bun scripts/arch/rules.ts --update\` to lower the baseline)` : ''
    console.log(`  ${now.toString().padStart(4)} / ${base.toString().padEnd(4)} ${n}${note}`)
  }

  if (failing.length > 0) {
    console.error(`\n${failing.length} new dependency rule violation(s):\n`)
    for (const v of failing) console.error(`  ${v.severity} ${v.rule}: ${v.message}\n`)
    console.error(`Fix them as each message says (rules: ${DOCS}). Do not add them to the baseline.`)
    process.exit(1)
  }
  console.log(`\nNo new violations (${((performance.now() - started) / 1000).toFixed(1)}s).`)
}

if (import.meta.main) main()

// Baselines only go down (docs/decisions/refactor-rule-tightening.md, item 1). Compares the baselines in
// the working tree with those at the branch's merge base on development:
//
// - a dependency rule may not gain an entry, disappear, or drop from "error" to "warn", unless an entry
//   in scripts/arch/baseline/approvals.json allows exactly that and names an accepted decision;
// - the size-budget baseline may not gain a file or a line (a file over budget goes through
//   scripts/arch/baseline/size-exceptions.json instead, see size-budget.ts).

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decisionProblem } from './decisions.ts'

const ROOT = join(import.meta.dir, '..', '..')
export const RULES_BASELINE = 'scripts/arch/baseline/dependency-rules.json'
export const SIZE_BASELINE = 'scripts/arch/baseline/size-budget.json'
export const APPROVALS = 'scripts/arch/baseline/approvals.json'

export type RuleEntry = { severity: 'warn' | 'error'; entries: string[] }
export type RulesBaseline = Record<string, RuleEntry>

/**
 * One approved raise. Exactly one of `keys` (entries a rule may gain), `initial` (a new rule starts with
 * its current entries), `removed` (the rule is deleted) or `severity` (the rule drops to "warn").
 */
export type Approval = {
  rule: string
  keys?: string[]
  initial?: true
  /** With `initial`: the most entries the new rule may start with. */
  count?: number
  removed?: true
  severity?: true
  decision: string
  reason: string
}

/** Reads either format: the current one, or the first one (rule -> entries, all "warn"). */
export function readRulesBaseline(text: string | null): RulesBaseline {
  if (text === null) return {}
  const raw = JSON.parse(text) as Record<string, string[] | RuleEntry>
  return Object.fromEntries(
    Object.entries(raw).map(([rule, v]) => [rule, Array.isArray(v) ? { severity: 'warn' as const, entries: v } : v]),
  )
}

export function readApprovals(): Approval[] {
  const file = join(ROOT, APPROVALS)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { approvals: Approval[] }).approvals : []
}

/** Every raise from `base` to `head` that no valid approval covers, as messages. */
export function unapprovedRaises(base: RulesBaseline, head: RulesBaseline, approvals: Approval[]): string[] {
  const out: string[] = []
  const valid = (a: Approval) => {
    const problem = decisionProblem(a.decision)
    if (problem) out.push(`approval for ${a.rule} names no accepted decision: ${problem}`)
    return !problem
  }
  const usable = approvals.filter(valid)
  const approved = (rule: string, test: (a: Approval) => boolean) => usable.some((a) => a.rule === rule && test(a))

  for (const [rule, was] of Object.entries(base)) {
    const now = head[rule]
    if (!now) {
      if (!approved(rule, (a) => a.removed === true)) out.push(`${rule} was removed from the baseline`)
      continue
    }
    if (was.severity === 'error' && now.severity !== 'error' && !approved(rule, (a) => a.severity === true)) {
      out.push(`${rule} dropped from "error" to "${now.severity}"`)
    }
    const known = new Set(was.entries)
    for (const key of now.entries) {
      if (!known.has(key) && !approved(rule, (a) => a.keys?.includes(key) === true)) out.push(`${rule} gained ${key}`)
    }
  }
  for (const [rule, now] of Object.entries(head)) {
    if (base[rule] || now.entries.length === 0) continue
    const fits = (a: Approval) => a.initial === true && (a.count === undefined || now.entries.length <= a.count)
    if (!approved(rule, fits)) out.push(`new rule ${rule} starts with ${now.entries.length} entries`)
  }
  return out
}

/** Files that entered the size baseline or grew in it. */
export function sizeRaises(base: Record<string, number>, head: Record<string, number>): string[] {
  const out: string[] = []
  for (const [file, lines] of Object.entries(head)) {
    const was = base[file]
    if (was === undefined) out.push(`${file} entered the size baseline (${lines} lines)`)
    else if (lines > was) out.push(`${file} grew in the size baseline from ${was} to ${lines} lines`)
  }
  return out
}

function git(args: string[]): string | null {
  const proc = Bun.spawnSync(['git', ...args], { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' })
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : null
}

/**
 * The branches a change lands on: development, and refactor/integration, where refactor leaves land
 * until a goal is done (docs/refactor/index.md). Compared with the nearer one, a leaf can't raise a
 * baseline that refactor/integration has already lowered.
 */
const TARGETS = ['development', 'refactor/integration']

/**
 * The commit to compare with: ARCH_BASE when set, else the newest merge base of HEAD with a target
 * branch (`github/…` or `origin/…`); on a target branch itself, HEAD's first parent.
 */
export function ratchetBase(): { ref: string; label: string } | null {
  const env = process.env.ARCH_BASE
  if (env) return { ref: env, label: env }
  const head = git(['rev-parse', 'HEAD'])
  const bases: { ref: string; label: string }[] = []
  for (const target of TARGETS) {
    for (const remote of ['github', 'origin']) {
      const branch = `${remote}/${target}`
      if (git(['rev-parse', '--verify', '--quiet', branch]) === null) continue
      const base = git(['merge-base', 'HEAD', branch])
      if (base === null) continue
      if (base === head) {
        const parent = git(['rev-parse', '--verify', '--quiet', 'HEAD^1'])
        if (parent) bases.push({ ref: parent, label: `HEAD^1 (HEAD is on ${branch})` })
      } else {
        bases.push({ ref: base, label: `merge base with ${branch}` })
      }
      break
    }
  }
  // The newest: the base every other base is an ancestor of.
  const isAncestor = (a: string, b: string) => git(['merge-base', '--is-ancestor', a, b]) !== null
  return bases.find((b) => bases.every((o) => o === b || isAncestor(o.ref, b.ref))) ?? bases[0] ?? null
}

export function fileAt(ref: string, path: string): string | null {
  return git(['show', `${ref}:${path}`])
}

/** Runs the ratchet; returns the failures (empty when every baseline only went down). */
export function checkRatchet(headRules: RulesBaseline, headSizes: Record<string, number>): { failures: string[]; label: string } {
  const base = ratchetBase()
  if (!base) {
    const msg = 'no development branch to compare baselines with (fetch github/development or set ARCH_BASE)'
    if (process.env.CI) return { failures: [msg], label: 'none' }
    console.warn(`warning: ${msg}; the ratchet was skipped.`)
    return { failures: [], label: 'skipped' }
  }
  const baseRules = readRulesBaseline(fileAt(base.ref, RULES_BASELINE))
  const baseSizes = JSON.parse(fileAt(base.ref, SIZE_BASELINE) ?? '{}') as Record<string, number>
  return {
    failures: [...unapprovedRaises(baseRules, headRules, readApprovals()), ...sizeRaises(baseSizes, headSizes)],
    label: base.label,
  }
}

function main() {
  const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
  const { failures, label } = checkRatchet(readRulesBaseline(read(RULES_BASELINE)), JSON.parse(read(SIZE_BASELINE)))
  if (failures.length > 0) {
    console.error(`\nBaselines went up against ${label}:\n`)
    for (const f of failures) console.error(`  ${f}`)
    console.error(
      "\nBaselines only go down. Fix the new violations instead. Raising a rule's baseline needs the person's " +
        'approval, recorded in scripts/arch/baseline/approvals.json with an accepted decision; a file over its ' +
        'size budget needs an entry in scripts/arch/baseline/size-exceptions.json (docs/refactor/rules.md).',
    )
    process.exit(1)
  }
  console.log(`Baselines did not go up (against ${label}).`)
}

if (import.meta.main) main()

// Baselines only go down (docs/decisions/refactor-rule-tightening.md, item 1). Compares the baselines in
// the working tree with those at the branch's merge base on development:
//
// - a dependency rule may not gain an entry, disappear, or drop from "error" to "warn", unless an entry
//   in scripts/arch/baseline/approvals.json allows exactly that and names an accepted decision;
// - the size-budget baseline may not gain a file or a line (a file over budget goes through
//   scripts/arch/baseline/size-exceptions.json instead, see size-budget.ts).
//
// A file git sees as renamed between the base and the working tree (`git diff --find-renames`, git's
// default similarity threshold) keeps its known entries under its new path: the base's paths are mapped
// before comparing, so a move is not a raise. A copy, or a move rewritten past the threshold, is a new
// file and its entries are new (accepted by the person 2026-12-06, docs/refactor/rules.md).
//
// A move already merged before the base (made on a parallel branch, say, while another branch wrote the
// baseline entry under the old path) is followed too: a baseline path missing from the working tree is read
// under the path git's history renamed it to, through every rename after it (accepted by the person
// 2026-12-06). A path that went without a rename stays as it is, and drops out as fixed.

import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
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

function git(args: string[], cwd = ROOT): string | null {
  const proc = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
  return proc.exitCode === 0 ? proc.stdout.toString().trim() : null
}

/** What `git diff -z` separates its fields with. */
const NUL = String.fromCharCode(0)

/** Old path -> new path for every rename in `git diff --name-status -z` output (R lines only). */
export function parseRenames(nameStatus: string): Map<string, string> {
  const renames = new Map<string, string>()
  const fields = nameStatus.split(NUL).filter((f) => f !== '')
  for (let i = 0; i < fields.length; ) {
    const status = fields[i]!
    if (status.startsWith('R') || status.startsWith('C')) {
      if (status.startsWith('R')) renames.set(fields[i + 1]!, fields[i + 2]!)
      i += 3
    } else {
      i += 2
    }
  }
  return renames
}

/** The renames from `base` to the working tree (tracked files: a move made with git mv or staged). */
export function renamesSince(base: string, cwd = ROOT): Map<string, string> {
  return parseRenames(git(['diff', '--find-renames', '--name-status', '-z', base], cwd) ?? '')
}

const DESKTOP_SRC = 'apps/desktop/src/'
/** The desktop's `@/` specifier for a source file: its path under src without the extension. */
const aliasOf = (path: string) => `@/${path.slice(DESKTOP_SRC.length).replace(/\.tsx?$/, '')}`

/** A relative specifier from `importer` to `file`, without the extension, as a desktop import writes it. */
function relativeSpecifier(importer: string, file: string): string {
  const rel = posix.relative(posix.dirname(importer), file.replace(/\.tsx?$/, ''))
  return rel.startsWith('.') ? rel : `./${rel}`
}

/**
 * An entry with its paths moved: entries are "path", "path: detail" or "from -> to", so a path is what
 * starts the entry or follows "-> ", up to a colon or a space. A detail naming a moved desktop module by
 * its `@/` specifier or by a path relative to the entry's file (R1-no-dynamic-import's `import(…)`) is moved
 * with it: it is the same import.
 */
export function movedEntry(entry: string, renames: ReadonlyMap<string, string>): string {
  const moved = entry.replace(/(^|-> )([^\s:]+)/g, (_m, before: string, path: string) => before + (renames.get(path) ?? path))
  const importer = moved.split(':')[0]!
  return moved.replace(/import\(([^)]+)\)/g, (whole, specifier: string) => {
    for (const [from, to] of renames) {
      if (!from.startsWith(DESKTOP_SRC) || !to.startsWith(DESKTOP_SRC)) continue
      if (aliasOf(from) === specifier) return `import(${aliasOf(to)})`
      if (specifier.startsWith('.') && relativeSpecifier(importer, from) === specifier) return `import(${relativeSpecifier(importer, to)})`
    }
    return whole
  })
}

/** The paths an entry names: what starts it, and what follows "-> " (see movedEntry). */
export function entryPaths(entry: string): string[] {
  return [...entry.matchAll(/(?:^|-> )([^\s:]+)/g)].map((m) => m[1]!)
}

/**
 * Old path -> the path it was renamed to, for every rename in HEAD's history (`git log -M`, newest first, so
 * the latest rename of a path wins), whichever branch made it.
 */
export function historyRenames(cwd = ROOT): Map<string, string> {
  const renames = new Map<string, string>()
  const fields = (git(['log', '-M', '--diff-filter=R', '--name-status', '-z', '--format=', 'HEAD'], cwd) ?? '').split(NUL).filter((f) => f.trim() !== '')
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [status, from, to] = [fields[i]!.trim(), fields[i + 1]!, fields[i + 2]!]
    if (status.startsWith('R') && !renames.has(from)) renames.set(from, to)
  }
  return renames
}

/** Where `path` is in the working tree: followed through `renames` while it is missing; unchanged when it never moved. */
export function currentPath(path: string, renames: ReadonlyMap<string, string>, exists: (path: string) => boolean): string {
  let at = path
  const seen = new Set<string>()
  while (!exists(at) && renames.has(at) && !seen.has(at)) {
    seen.add(at)
    at = renames.get(at)!
  }
  return exists(at) ? at : path
}

/** Each of `paths` missing from the working tree that history renamed, to the path it has now. */
export function mergedRenames(paths: Iterable<string>, cwd = ROOT, exists = (p: string) => existsSync(join(cwd, p))): Map<string, string> {
  const missing = [...new Set(paths)].filter((p) => !exists(p))
  if (missing.length === 0) return new Map()
  const history = historyRenames(cwd)
  const out = new Map<string, string>()
  for (const path of missing) {
    const now = currentPath(path, history, exists)
    if (now !== path) out.set(path, now)
  }
  return out
}

/** A rules baseline with its paths as the working tree has them: moved on this branch (`branch`), or before it. */
export function followRulesToTree(baseline: RulesBaseline, branch: ReadonlyMap<string, string>, cwd = ROOT): RulesBaseline {
  const moved = followRenames(baseline, branch)
  return followRenames(moved, mergedRenames(Object.values(moved).flatMap((v) => v.entries.flatMap(entryPaths)), cwd))
}

/** The size baseline with its paths as the working tree has them, as followRulesToTree. */
export function followSizesToTree(baseline: Record<string, number>, branch: ReadonlyMap<string, string>, cwd = ROOT): Record<string, number> {
  const moved = followSizeRenames(baseline, branch)
  return followSizeRenames(moved, mergedRenames(Object.keys(moved), cwd))
}

/** The renames on this branch: from the ratchet's base to the working tree (none without a base). */
export function branchRenames(): Map<string, string> {
  const base = ratchetBase()
  return base ? renamesSince(base.ref) : new Map()
}

/** `base` with its entries' paths mapped through `renames`. */
export function followRenames(base: RulesBaseline, renames: ReadonlyMap<string, string>): RulesBaseline {
  if (renames.size === 0) return base
  return Object.fromEntries(
    Object.entries(base).map(([rule, v]) => [rule, { ...v, entries: v.entries.map((e) => movedEntry(e, renames)) }]),
  )
}

/** The size baseline with moved files under their new paths. */
export function followSizeRenames(base: Record<string, number>, renames: ReadonlyMap<string, string>): Record<string, number> {
  if (renames.size === 0) return base
  return Object.fromEntries(Object.entries(base).map(([file, lines]) => [renames.get(file) ?? file, lines]))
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
  const renames = renamesSince(base.ref)
  const baseRules = followRulesToTree(readRulesBaseline(fileAt(base.ref, RULES_BASELINE)), renames)
  const baseSizes = followSizesToTree(JSON.parse(fileAt(base.ref, SIZE_BASELINE) ?? '{}') as Record<string, number>, renames)
  // The working tree's baselines may name a path moved before the base, too.
  const head = followRulesToTree(headRules, new Map())
  const heads = followSizesToTree(headSizes, new Map())
  return {
    failures: [...unapprovedRaises(baseRules, head, readApprovals()), ...sizeRaises(baseSizes, heads)],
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

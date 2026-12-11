import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { followRenames, followSizeRenames, movedEntry, parseRenames, renamesSince, sizeRaises, unapprovedRaises, type RulesBaseline } from './ratchet.ts'

// The ratchet follows git renames (docs/refactor/rules.md, "Baselines only go down"): a moved file keeps
// its known entries; a moved file that gains a violation, a copy, or a move rewritten past git's
// similarity threshold still raises.

const repo = mkdtempSync(join(tmpdir(), 'ratchet-'))
const git = (...args: string[]) => {
  const proc = Bun.spawnSync(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' })
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${proc.stderr.toString()}`)
  return proc.stdout.toString().trim()
}
afterAll(() => rmSync(repo, { recursive: true, force: true }))

/** Forty distinct lines: enough for git to measure similarity. */
const body = (tag: string) => Array.from({ length: 40 }, (_, i) => `export const ${tag}${i} = ${i} // line ${i} of ${tag}`).join('\n') + '\n'

git('init', '-q')
git('config', 'user.email', 'test@example.com')
git('config', 'user.name', 'test')
git('config', 'core.autocrlf', 'false')
mkdirSync(join(repo, 'src/stores'), { recursive: true })
for (const name of ['moved', 'copied', 'rewritten']) writeFileSync(join(repo, `src/stores/${name}-store.ts`), body(name))
git('add', '.')
git('commit', '-q', '-m', 'base')
const base = git('rev-parse', 'HEAD')

mkdirSync(join(repo, 'src/features/layout/model'), { recursive: true })
git('mv', 'src/stores/moved-store.ts', 'src/features/layout/model/moved-store.ts')
copyFileSync(join(repo, 'src/stores/copied-store.ts'), join(repo, 'src/features/layout/model/copied-store.ts'))
git('mv', 'src/stores/rewritten-store.ts', 'src/features/layout/model/rewritten-store.ts')
writeFileSync(join(repo, 'src/features/layout/model/rewritten-store.ts'), body('other'))
git('add', '.')
const renames = renamesSince(base, repo)

const baseline = (entries: string[]): RulesBaseline => ({ R9: { severity: 'warn', entries } })

test('git sees the move as a rename, not the copy or the rewritten move', () => {
  expect([...renames]).toEqual([['src/stores/moved-store.ts', 'src/features/layout/model/moved-store.ts']])
})

test("a moved file's known entries are not new", () => {
  const was = baseline(['src/stores/moved-store.ts', 'src/stores/moved-store.ts: setX', 'src/a.ts -> src/stores/moved-store.ts'])
  const now = baseline([
    'src/features/layout/model/moved-store.ts',
    'src/features/layout/model/moved-store.ts: setX',
    'src/a.ts -> src/features/layout/model/moved-store.ts'
  ])
  expect(unapprovedRaises(followRenames(was, renames), now, [])).toEqual([])
})

test('a moved file that gains a violation still fails', () => {
  const was = baseline(['src/stores/moved-store.ts: setX'])
  const now = baseline(['src/features/layout/model/moved-store.ts: setX', 'src/features/layout/model/moved-store.ts: setY'])
  expect(unapprovedRaises(followRenames(was, renames), now, [])).toEqual(['R9 gained src/features/layout/model/moved-store.ts: setY'])
})

test("a copy's entries are new: the original keeps its own", () => {
  const was = baseline(['src/stores/copied-store.ts'])
  const now = baseline(['src/stores/copied-store.ts', 'src/features/layout/model/copied-store.ts'])
  expect(unapprovedRaises(followRenames(was, renames), now, [])).toEqual(['R9 gained src/features/layout/model/copied-store.ts'])
})

test("a move rewritten past the threshold is a new file: its entries are new", () => {
  const was = baseline(['src/stores/rewritten-store.ts'])
  const now = baseline(['src/features/layout/model/rewritten-store.ts'])
  expect(unapprovedRaises(followRenames(was, renames), now, [])).toEqual(['R9 gained src/features/layout/model/rewritten-store.ts'])
})

test('the size baseline follows a move, and a moved file that grew still fails', () => {
  const moved = followSizeRenames({ 'src/stores/moved-store.ts': 700, 'src/other.ts': 650 }, renames)
  expect(moved).toEqual({ 'src/features/layout/model/moved-store.ts': 700, 'src/other.ts': 650 })
  expect(sizeRaises(moved, { 'src/features/layout/model/moved-store.ts': 700, 'src/other.ts': 650 })).toEqual([])
  expect(sizeRaises(moved, { 'src/features/layout/model/moved-store.ts': 710, 'src/other.ts': 650 })).toEqual([
    'src/features/layout/model/moved-store.ts grew in the size baseline from 700 to 710 lines'
  ])
})

test('entry paths are mapped where a path stands: at the start and after "-> ", not inside another path', () => {
  const map = new Map([['a/b.ts', 'c/b.ts']])
  expect(movedEntry('a/b.ts', map)).toBe('c/b.ts')
  expect(movedEntry('a/b.ts: import(x)', map)).toBe('c/b.ts: import(x)')
  expect(movedEntry('x/y.ts -> a/b.ts', map)).toBe('x/y.ts -> c/b.ts')
  expect(movedEntry('z/a/b.ts', map)).toBe('z/a/b.ts')
})

test('parseRenames reads only R lines of -z output', () => {
  const out = ['M', 'x.ts', 'R092', 'old.ts', 'new.ts', 'A', 'added.ts', 'C075', 'src.ts', 'copy.ts', 'D', 'gone.ts', ''].join(String.fromCharCode(0))
  expect([...parseRenames(out)]).toEqual([['old.ts', 'new.ts']])
})

test("a dynamic import's @/ specifier of a moved desktop module moves with it; another specifier does not", () => {
  const map = new Map([['apps/desktop/src/stores/tab-layout-store.ts', 'apps/desktop/src/features/layout/model/tab-layout-store.ts']])
  expect(movedEntry('apps/desktop/src/dev/perf-hook.ts: import(@/stores/tab-layout-store)', map)).toBe(
    'apps/desktop/src/dev/perf-hook.ts: import(@/features/layout/model/tab-layout-store)'
  )
  expect(movedEntry('apps/desktop/src/dev/perf-hook.ts: import(@/features/layout)', map)).toBe('apps/desktop/src/dev/perf-hook.ts: import(@/features/layout)')
})

test("a dynamic import's relative specifier of a moved desktop module moves with it", () => {
  const map = new Map([['apps/desktop/src/components/WorkspaceWindow.tsx', 'apps/desktop/src/components/PaneWindow.tsx']])
  expect(movedEntry('apps/desktop/src/main.tsx: import(./components/WorkspaceWindow)', map)).toBe('apps/desktop/src/main.tsx: import(./components/PaneWindow)')
  expect(movedEntry('apps/desktop/src/main.tsx: import(./components/DashboardWindow)', map)).toBe('apps/desktop/src/main.tsx: import(./components/DashboardWindow)')
})

import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { followRulesToTree, followSizesToTree, mergedRenames, sizeRaises, unapprovedRaises, type RulesBaseline } from './ratchet.ts'

// The ratchet follows renames already merged (docs/refactor/rules.md, "Baselines only go down", accepted by
// the person 2026-12-06): a baseline path missing from the working tree is read under the path history
// renamed it to, however many renames later; a path that went without a rename stays; a renamed file that
// gains a violation still fails.

const repo = mkdtempSync(join(tmpdir(), 'ratchet-merged-'))
const git = (...args: string[]) => {
  const proc = Bun.spawnSync(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' })
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${proc.stderr.toString()}`)
  return proc.stdout.toString().trim()
}
afterAll(() => rmSync(repo, { recursive: true, force: true }))

/** Forty distinct lines: enough for git to measure similarity. */
const body = (tag: string) => Array.from({ length: 40 }, (_, i) => `export const ${tag}${i} = ${i} // line ${i} of ${tag}`).join('\n') + '\n'
const write = (path: string, text: string) => {
  mkdirSync(join(repo, path, '..'), { recursive: true })
  writeFileSync(join(repo, path), text)
}

git('init', '-q', '-b', 'main')
git('config', 'user.email', 'test@example.com')
git('config', 'user.name', 'test')
git('config', 'core.autocrlf', 'false')
for (const name of ['parallel', 'chain', 'gone']) write(`src/${name}.ts`, body(name))
git('add', '.')
git('commit', '-q', '-m', 'base')

// A parallel branch moves a file and is merged, while main went on under the old path (the case of a
// baseline written before the move was merged).
git('switch', '-q', '-c', 'side')
mkdirSync(join(repo, 'src/moved'), { recursive: true })
git('mv', 'src/parallel.ts', 'src/moved/parallel.ts')
git('commit', '-q', '-m', 'move on a parallel branch')
git('switch', '-q', 'main')
write('src/other.ts', body('other'))
git('add', '.')
git('commit', '-q', '-m', 'main goes on')
git('merge', '-q', '--no-ff', '-m', 'merge side', 'side')

// A chain of two renames, and a file deleted without one.
mkdirSync(join(repo, 'src/b'), { recursive: true })
git('mv', 'src/chain.ts', 'src/b/chain.ts')
git('commit', '-q', '-m', 'first move')
mkdirSync(join(repo, 'src/c'), { recursive: true })
git('mv', 'src/b/chain.ts', 'src/c/chain.ts')
git('commit', '-q', '-m', 'second move')
git('rm', '-q', 'src/gone.ts')
git('commit', '-q', '-m', 'delete')

const rules = (entries: string[]): RulesBaseline => ({ TP3: { severity: 'warn', entries } })

test('a rename merged earlier from a parallel branch is followed', () => {
  expect(mergedRenames(['src/parallel.ts'], repo)).toEqual(new Map([['src/parallel.ts', 'src/moved/parallel.ts']]))
})

test('a chain of two renames is followed to the path the file has now', () => {
  expect(mergedRenames(['src/chain.ts', 'src/b/chain.ts'], repo)).toEqual(
    new Map([
      ['src/chain.ts', 'src/c/chain.ts'],
      ['src/b/chain.ts', 'src/c/chain.ts']
    ])
  )
})

test('a deleted file, and a path that still exists, are left as they are', () => {
  expect(mergedRenames(['src/gone.ts', 'src/other.ts'], repo)).toEqual(new Map())
})

test("an entry under the old path is not new; the renamed file's new violation still fails; the deleted file's entry drops out", () => {
  const base = followRulesToTree(rules(['src/parallel.ts: workspaceId', 'src/chain.ts: allWorkspaces', 'src/gone.ts: workspaceId']), new Map(), repo)
  expect(base.TP3!.entries).toEqual(['src/moved/parallel.ts: workspaceId', 'src/c/chain.ts: allWorkspaces', 'src/gone.ts: workspaceId'])
  const head = rules(['src/moved/parallel.ts: workspaceId', 'src/c/chain.ts: allWorkspaces'])
  expect(unapprovedRaises(base, head, [])).toEqual([])
  const grown = rules(['src/moved/parallel.ts: workspaceId', 'src/moved/parallel.ts: selectWorkspace', 'src/c/chain.ts: allWorkspaces'])
  expect(unapprovedRaises(base, grown, [])).toEqual(['TP3 gained src/moved/parallel.ts: selectWorkspace'])
})

test('a stale path in the working tree baseline itself is read under its new path too', () => {
  const head = followRulesToTree(rules(['src/parallel.ts: workspaceId']), new Map(), repo)
  expect(head.TP3!.entries).toEqual(['src/moved/parallel.ts: workspaceId'])
})

test('the size baseline follows merged renames, and a grown file still fails', () => {
  const sizes = followSizesToTree({ 'src/chain.ts': 700, 'src/gone.ts': 650 }, new Map(), repo)
  expect(sizes).toEqual({ 'src/c/chain.ts': 700, 'src/gone.ts': 650 })
  expect(sizeRaises(sizes, { 'src/c/chain.ts': 700 })).toEqual([])
  expect(sizeRaises(sizes, { 'src/c/chain.ts': 720 })).not.toEqual([])
})

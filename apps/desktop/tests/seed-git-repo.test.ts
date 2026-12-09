import { afterEach, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitRepo, isWorkTree } from '../scripts/seed-git-repo.ts'

// A preview's seeded project must be a git repository, or the repository place of the quick command
// dialog is disabled there (docs/specs/quick-command-destinations.md). The OS's temp cleanup deletes
// everything in an old `.git` but git's read-only objects.

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'zomfy-seed-'))
  dirs.push(dir)
  return dir
}

const head = (path: string) => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path, encoding: 'utf8' }).stdout.trim()

test('a .git of objects only is made a repository again', async () => {
  const path = await folder()
  const object = join(path, '.git', 'objects', '76', '1f6da3f7c4d42a4e6510c8dfb11debec24f6b9')
  await mkdir(join(object, '..'), { recursive: true })
  await writeFile(object, 'x')
  await chmod(object, 0o444)
  expect(isWorkTree(path)).toBe(false)
  await gitRepo(path, 'storefront')
  expect(isWorkTree(path)).toBe(true)
  expect(head(path)).toMatch(/^[0-9a-f]{40}$/)
})

test('a working repository is kept as it is', async () => {
  const path = await folder()
  await gitRepo(path, 'storefront')
  const before = head(path)
  await gitRepo(path, 'storefront')
  expect(head(path)).toBe(before)
})

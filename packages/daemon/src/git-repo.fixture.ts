import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from './git-cli.ts'

// A test repository that many tests start from, made once per file and copied for each test. Making
// it takes six git processes (init, four configs, add and commit), 1.5-3 s on Windows; a copy of its
// folder takes a fraction of that and gives each test the same repository, byte for byte.

/** A repository on `main` whose one commit adds `file` with `text`, set up so tests can commit. */
export async function makeTemplateRepo(file = 'a.txt', text = 'one\n'): Promise<{ path: string; remove: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'git-template-'))
  const path = join(root, 'repo')
  await git(root, ['init', '-b', 'main', path])
  for (const [key, value] of [
    ['user.name', 't'],
    ['user.email', 't@example.com'],
    ['commit.gpgsign', 'false'],
    ['core.autocrlf', 'false']
  ] as const) {
    await git(path, ['config', key, value])
  }
  await writeFile(join(path, file), text)
  await git(path, ['add', file])
  await git(path, ['commit', '-m', `edit ${file}`])
  return { path, remove: () => rm(root, { recursive: true, force: true }) }
}

/** A copy of the template at `path`: a repository of its own, with nothing shared. */
export async function copyRepo(template: string, path: string): Promise<void> {
  await cp(template, path, { recursive: true })
}

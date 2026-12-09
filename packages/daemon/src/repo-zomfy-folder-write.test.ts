import { afterEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { removeRepoQuickCommand, saveRepoQuickCommand } from './repo-zomfy-folder.ts'

// docs/specs/quick-command-destinations.md: writing a repository's .zomfy/quick-commands.yaml in place.

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const FILE = '.zomfy/quick-commands.yaml'

async function repo(text?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'zomfy-repo-write-'))
  dirs.push(dir)
  if (text !== undefined) {
    await mkdir(join(dir, '.zomfy'), { recursive: true })
    await writeFile(join(dir, FILE), text)
  }
  return dir
}

const read = (dir: string) => readFile(join(dir, FILE), 'utf8')

const SHARED = `# .zomfy/quick-commands.yaml
- label: Tests
  run: bun test

# the dev server
- label: Dev server
  run: bun run dev
  enter: true          # the default
- label: Review the diff
  agent: claude        # an agent command
  prompt: Review the uncommitted changes for bugs.
# end
`

test('a new quick command is appended; the other entries, their comments and blank lines stay as written', async () => {
  const dir = await repo(SHARED)
  const after = await saveRepoQuickCommand(dir, { label: 'Lint', action: 'terminal-command', command: 'bun run lint', appendEnter: true })
  expect(await read(dir)).toBe(SHARED.replace('# end\n', '- label: Lint\n  run: bun run lint\n# end\n'))
  expect(after.commands.map((c) => c.id)).toEqual(['Tests', 'Dev server', 'Review the diff', 'Lint'])
})

test('editing a quick command changes only its own lines, in place', async () => {
  const dir = await repo(SHARED)
  await saveRepoQuickCommand(dir, { id: 'Dev server', label: 'Dev server', action: 'terminal-command', command: 'bun run dev --open', appendEnter: true })
  expect(await read(dir)).toBe(SHARED.replace('run: bun run dev\n', 'run: bun run dev --open\n').replace('enter: true          #', 'enter: true #'))
})

test('a reworded label keeps the id it had, so pins still find it', async () => {
  const dir = await repo(SHARED)
  const after = await saveRepoQuickCommand(dir, { id: 'Tests', label: 'Unit tests', action: 'terminal-command', command: 'bun test', appendEnter: true })
  expect(await read(dir)).toBe(SHARED.replace('- label: Tests\n', '- label: Unit tests\n  id: Tests\n'))
  expect(after.commands[0]).toMatchObject({ id: 'Tests', label: 'Unit tests' })
})

test('id is written only when the label alone would not give a unique id', async () => {
  const dir = await repo('- label: Tests\n  run: bun test\n')
  await saveRepoQuickCommand(dir, { label: 'Lint', action: 'terminal-command', command: 'bun run lint', appendEnter: true })
  const after = await saveRepoQuickCommand(dir, { label: 'Tests', action: 'terminal-command', command: 'bun test --watch', appendEnter: false })
  expect(await read(dir)).toBe(
    '- label: Tests\n  run: bun test\n- label: Lint\n  run: bun run lint\n- label: Tests\n  id: Tests 2\n  run: bun test --watch\n  enter: false\n'
  )
  expect(after.commands.map((c) => c.id)).toEqual(['Tests', 'Lint', 'Tests 2'])
})

test('switching a quick command to an agent prompt replaces its keys', async () => {
  const dir = await repo(SHARED)
  await saveRepoQuickCommand(dir, { id: 'Tests', label: 'Tests', action: 'agent-prompt', agent: 'claude', prompt: 'Run the tests\nand fix them.' })
  const after = await read(dir)
  expect(after).toContain('- label: Tests\n  agent: claude\n  prompt: |-\n    Run the tests\n    and fix them.\n\n# the dev server\n')
  expect(after.endsWith(SHARED.slice(SHARED.indexOf('# the dev server')))).toBe(true)
})

test('removing a quick command leaves the others, their comments and one blank line', async () => {
  const dir = await repo(SHARED)
  const after = await removeRepoQuickCommand(dir, 'Tests')
  const withoutTests = SHARED.replace('- label: Tests\n  run: bun test\n', '')
  expect(await read(dir)).toBe(withoutTests)
  expect(after.commands.map((c) => c.id)).toEqual(['Dev server', 'Review the diff'])
  await removeRepoQuickCommand(dir, 'Review the diff')
  expect(await read(dir)).toBe(
    withoutTests.replace('- label: Review the diff\n  agent: claude        # an agent command\n  prompt: Review the uncommitted changes for bugs.\n', '')
  )
})

test('removing an entry between two blank lines leaves one of them', async () => {
  const dir = await repo('- label: A\n  run: a\n\n- label: B\n  run: b\n\n- label: C\n  run: c\n')
  await removeRepoQuickCommand(dir, 'B')
  expect(await read(dir)).toBe('- label: A\n  run: a\n\n- label: C\n  run: c\n')
})

test('a missing .zomfy folder and file are created with the one entry', async () => {
  const dir = await repo()
  const after = await saveRepoQuickCommand(dir, { label: 'Tests', action: 'terminal-command', command: 'bun test', appendEnter: true })
  expect(await read(dir)).toBe('- label: Tests\n  run: bun test\n')
  expect(after.commands).toHaveLength(1)
})

test('a file of comments only gets the entry after them', async () => {
  const dir = await repo('# shared commands\n')
  await saveRepoQuickCommand(dir, { label: 'Tests', action: 'terminal-command', command: 'bun test', appendEnter: true })
  expect(await read(dir)).toBe('# shared commands\n- label: Tests\n  run: bun test\n')
})

test('CRLF line endings stay CRLF', async () => {
  const dir = await repo('- label: Tests\r\n  run: bun test\r\n')
  await saveRepoQuickCommand(dir, { label: 'Lint', action: 'terminal-command', command: 'bun run lint', appendEnter: true })
  expect(await read(dir)).toBe('- label: Tests\r\n  run: bun test\r\n- label: Lint\r\n  run: bun run lint\r\n')
})

test('a file that cannot be read is never written', async () => {
  for (const broken of ['- label: Tests\n  run: [unclosed\n', 'label: Tests\nrun: bun test\n']) {
    const dir = await repo(broken)
    const entry = { label: 'Lint', action: 'terminal-command' as const, command: 'bun run lint', appendEnter: true }
    await expect(saveRepoQuickCommand(dir, entry)).rejects.toThrow()
    await expect(removeRepoQuickCommand(dir, 'Tests')).rejects.toThrow()
    expect(await read(dir)).toBe(broken)
  }
})

test('a folder that is the home directory is never written', async () => {
  const home = await repo()
  const entry = { label: 'Tests', action: 'terminal-command' as const, command: 'bun test', appendEnter: true }
  await expect(saveRepoQuickCommand(home, entry, home)).rejects.toThrow()
  expect(await stat(join(home, '.zomfy')).catch(() => null)).toBeNull()
})

import { afterEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readHookFile } from './project-hooks.ts'
import { isHomeFolder, parseRepoQuickCommands, readRepoQuickCommands, readRepoScripts } from './repo-zomfy-folder.ts'

// docs/specs/repo-zomfy-folder.md

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function repo(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'zomfy-repo-'))
  dirs.push(dir)
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(dir, name, '..'), { recursive: true })
    await writeFile(join(dir, name), text)
  }
  return dir
}

const FILE = '/r/.zomfy/quick-commands.yaml'

test('commands are read in the file order, an id defaulting to the label and enter to true', () => {
  const read = parseRepoQuickCommands(
    `- label: Tests
  run: bun test
- label: Dev server
  id: dev
  run: bun run dev
  enter: false
  colour: blue          # unknown keys are ignored
- label: Review the diff
  agent: claude
  prompt: Review the uncommitted changes for bugs.
`,
    FILE
  )
  expect(read.dropped).toEqual([])
  expect(read.commands).toEqual([
    { id: 'Tests', label: 'Tests', source: 'repo', file: FILE, action: 'terminal-command', command: 'bun test', appendEnter: true },
    { id: 'dev', label: 'Dev server', source: 'repo', file: FILE, action: 'terminal-command', command: 'bun run dev', appendEnter: false },
    { id: 'Review the diff', label: 'Review the diff', source: 'repo', file: FILE, action: 'agent-prompt', agent: 'claude', prompt: 'Review the uncommitted changes for bugs.' }
  ])
})

test('a bad entry is dropped with its reason and the others stay', () => {
  const read = parseRepoQuickCommands(
    `- run: no label
- label: Both
  run: x
  agent: claude
  prompt: y
- label: No agent
  prompt: hi
- label: Neither
- label: Bad enter
  run: x
  enter: maybe
- label: Good
  run: ok
- label: Good
  run: twice
- plain text
`,
    FILE
  )
  expect(read.commands.map((c) => c.id)).toEqual(['Good'])
  expect(read.dropped).toEqual([
    'command 1 dropped: it has no "label"',
    'command 2 dropped: it has both "run" and "agent"',
    'command 3 dropped: it has no "agent"',
    'command 4 dropped: it has neither "run" nor "agent"',
    'command 5 dropped: "enter" is not true or false',
    'command 7 dropped: the id "Good" is used twice',
    'command 8 dropped: it is not a mapping'
  ])
})

test('an agent Zomfy cannot chat with is listed as saved, for the window to grey', () => {
  const read = parseRepoQuickCommands('- label: Aider\n  agent: aider\n  prompt: hi\n', FILE)
  expect(read.dropped).toEqual([])
  expect(read.commands).toEqual([{ id: 'Aider', label: 'Aider', source: 'repo', file: FILE, action: 'agent-prompt', agent: 'aider', prompt: 'hi' }])
})

test('an empty file has no commands; a file of the wrong shape or bad YAML is an error', async () => {
  expect(parseRepoQuickCommands('', FILE).commands).toEqual([])
  expect(() => parseRepoQuickCommands('label: tests', FILE)).toThrow('The file is not a list of quick commands')
  expect(() => parseRepoQuickCommands('just text', FILE)).toThrow()
  const dir = await repo({ '.zomfy/quick-commands.yaml': '[\n- label: x' })
  const read = await readRepoQuickCommands(dir, '/nowhere')
  expect(read.commands).toEqual([])
  expect(read.error?.file).toBe(join(dir, '.zomfy/quick-commands.yaml'))
  expect(read.error?.message.length).toBeGreaterThan(0)
})

test('a folder with no file has no commands and no error', async () => {
  const dir = await repo({})
  expect(await readRepoQuickCommands(dir, '/nowhere')).toEqual({ commands: [], dropped: [] })
})

test('an edit to the file is read the next time', async () => {
  const dir = await repo({ '.zomfy/quick-commands.yaml': '- label: One\n  run: a\n' })
  expect((await readRepoQuickCommands(dir, '/nowhere')).commands.map((c) => c.label)).toEqual(['One'])
  await writeFile(join(dir, '.zomfy/quick-commands.yaml'), '- label: One\n  run: a\n- label: Two\n  run: b\n')
  expect((await readRepoQuickCommands(dir, '/nowhere')).commands.map((c) => c.label)).toEqual(['One', 'Two'])
})

test("the host's home directory is never read: its .zomfy is Zomfy's own data", async () => {
  const dir = await repo({ '.zomfy/quick-commands.yaml': '- label: One\n  run: a\n', '.zomfy/scripts.yaml': 'setup: bun install\n' })
  expect(isHomeFolder(dir, dir)).toBe(true)
  expect(isHomeFolder(join(dir, 'sub'), dir)).toBe(false)
  expect(isHomeFolder(`${dir}/`, dir)).toBe(true)
  expect(await readRepoQuickCommands(dir, dir)).toEqual({ commands: [], dropped: [] })
  expect(await readRepoScripts(dir, dir)).toBeNull()
  expect(await readHookFile(dir, dir)).toEqual({ file: null, hooks: {} })
  // The same folder as a repository elsewhere is read.
  expect((await readRepoQuickCommands(dir, '/nowhere')).commands).toHaveLength(1)
  expect(await readRepoScripts(dir, '/nowhere')).toEqual({ setup: 'bun install', archive: undefined })
})

test('worktree scripts come from .zomfy/scripts.yaml, then orca.yaml; a root zomfy.yaml is ignored', async () => {
  const orca = 'scripts:\n  setup: orca setup\n  archive: orca archive\n'
  const all = await repo({ '.zomfy/scripts.yaml': 'setup: zomfy setup\n', 'orca.yaml': orca, 'zomfy.yaml': 'scripts:\n  setup: old\n' })
  expect(await readHookFile(all, '/nowhere')).toEqual({ file: '.zomfy/scripts.yaml', hooks: { setup: 'zomfy setup', archive: undefined } })
  const orcaOnly = await repo({ 'orca.yaml': orca, 'zomfy.yaml': 'scripts:\n  setup: old\n' })
  expect(await readHookFile(orcaOnly, '/nowhere')).toEqual({ file: 'orca.yaml', hooks: { setup: 'orca setup', archive: 'orca archive' } })
  const oldOnly = await repo({ 'zomfy.yaml': 'scripts:\n  setup: old\n' })
  expect(await readHookFile(oldOnly, '/nowhere')).toEqual({ file: null, hooks: {} })
})

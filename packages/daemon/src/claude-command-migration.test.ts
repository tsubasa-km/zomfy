import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateClaudeCommand } from './claude-command-migration.ts'

let home: string
const lines: string[] = []
const read = async (name: string) => JSON.parse(await readFile(join(home, name), 'utf8'))
const exists = (name: string) => stat(join(home, name)).then(() => true, () => false)

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'claude-command-migration-'))
  lines.length = 0
})
afterEach(() => rm(home, { recursive: true, force: true }))

test("moves the host's Claude command into Claude's launch settings and removes the old key", async () => {
  await writeFile(join(home, 'settings.json'), JSON.stringify({ defaultShellId: 'pwsh', claudeExecutablePath: 'C:\\tools\\claude.exe' }))
  await writeFile(join(home, 'chat-agents.json'), JSON.stringify({
    claude: { command: 'unused', env: { CLAUDE_CONFIG_DIR: 'work' }, claudeChrome: true },
    codex: { command: null, env: {} }
  }))
  await migrateClaudeCommand(home, (line) => lines.push(line))
  expect(await read('settings.json')).toEqual({ defaultShellId: 'pwsh' })
  expect(await read('chat-agents.json')).toEqual({
    claude: { command: 'C:\\tools\\claude.exe', env: { CLAUDE_CONFIG_DIR: 'work' }, claudeChrome: true },
    codex: { command: null, env: {} }
  })
  expect(lines).toHaveLength(1)
})

test('creates the launch settings when the host had none', async () => {
  await writeFile(join(home, 'settings.json'), JSON.stringify({ claudeExecutablePath: '/usr/local/bin/claude' }))
  await migrateClaudeCommand(home, () => undefined)
  expect(await read('chat-agents.json')).toEqual({ claude: { command: '/usr/local/bin/claude', env: {} } })
  expect(await read('settings.json')).toEqual({})
})

test('an empty old command only removes the key', async () => {
  await writeFile(join(home, 'settings.json'), JSON.stringify({ claudeExecutablePath: null, summarizeThreadTitles: true }))
  await migrateClaudeCommand(home, (line) => lines.push(line))
  expect(await read('settings.json')).toEqual({ summarizeThreadTitles: true })
  expect(await exists('chat-agents.json')).toBe(false)
  expect(lines).toEqual([])
})

test('runs once: a migrated home, or one without settings, is left as it is', async () => {
  await migrateClaudeCommand(home, () => undefined)
  expect(await exists('settings.json')).toBe(false)
  const migrated = JSON.stringify({ defaultShellId: null })
  await writeFile(join(home, 'settings.json'), migrated)
  await writeFile(join(home, 'chat-agents.json'), JSON.stringify({ claude: { command: 'mine', env: {} } }))
  await migrateClaudeCommand(home, () => undefined)
  expect(await readFile(join(home, 'settings.json'), 'utf8')).toBe(migrated)
  expect(await read('chat-agents.json')).toEqual({ claude: { command: 'mine', env: {} } })
})

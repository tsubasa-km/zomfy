import { expect, test } from 'bun:test'
import { requireClaudeExecutable, rememberingFinder } from './claude-executable.ts'

test('claude not found for a moment is used where it last was, while its file is there', async () => {
  const answers = ['C:/bin/claude.exe', undefined]
  const find = rememberingFinder(async () => answers.shift(), () => true, 0)
  expect(await find()).toBe('C:/bin/claude.exe')
  expect(await find()).toBe('C:/bin/claude.exe')
})

test('gone with its file, it is waited for, then given up', async () => {
  const answers = ['/old/claude', undefined, undefined, '/new/claude']
  const find = rememberingFinder(async () => answers.shift(), () => false, 1000, 1)
  await find()
  expect(await find()).toBe('/new/claude')
  const gone = rememberingFinder(async () => answers.shift(), () => false, 5, 1)
  answers.push('/x/claude')
  await gone()
  expect(await gone()).toBeUndefined()
})

test('never found, it is not waited for', async () => {
  const at = Date.now()
  expect(await rememberingFinder(async () => undefined)()).toBeUndefined()
  expect(Date.now() - at).toBeLessThan(500)
})

test('starting Claude where there is none says so', async () => {
  await expect(requireClaudeExecutable(async () => undefined)).rejects.toThrow('Claude Code was not found on this host')
})

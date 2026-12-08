import { expect, test } from 'bun:test'
import type { QuickCommandList } from '@zomfy/protocol'
import { parsePin, resolvePins } from '../src/lib/new-tab-pins.ts'
import { repoCommandPin, splitQuickCommandList } from '../src/lib/quick-commands.ts'

// docs/specs/repo-zomfy-folder.md: a pinned repository command acts on the pane's tools' folder and is
// greyed (no leaf) when that folder's .zomfy/quick-commands.yaml has no command with its id.

const FILE = '/repo/.zomfy/quick-commands.yaml'

const listed: QuickCommandList = {
  commands: [
    { id: 'mine', label: 'Mine', action: 'terminal-command', command: 'ls', appendEnter: true, scope: { type: 'global' }, source: 'own' },
    { id: 'tests', label: 'Tests', action: 'terminal-command', command: 'bun test', appendEnter: true, source: 'repo', file: FILE }
  ]
}

/** The leaves a pane offers for a folder's list, as the quick pick builds their pins. */
function leaves(list: QuickCommandList) {
  const { own, repo } = splitQuickCommandList(list)
  return [...own.map((c) => ({ pin: `command:${c.id}` })), ...repo.commands.map((c) => ({ pin: repoCommandPin(c.id) }))]
}

test('a repository command pins as repo-command:<id>', () => {
  expect(repoCommandPin('tests')).toBe('repo-command:tests')
  expect(parsePin('repo-command:tests')).toEqual({ kind: 'repo-command', key: 'tests' })
})

test('the list splits into the own commands, without their source, and the repository ones', () => {
  const { own, repo } = splitQuickCommandList({ ...listed, repoError: { file: FILE, message: 'bad' } })
  expect(own).toEqual([{ id: 'mine', label: 'Mine', action: 'terminal-command', command: 'ls', appendEnter: true, scope: { type: 'global' } }])
  expect(repo.commands.map((c) => c.id)).toEqual(['tests'])
  expect(repo.error).toEqual({ file: FILE, message: 'bad' })
})

test('the pin runs in a folder whose file has the command and is greyed where it has not', () => {
  const pins = ['repo-command:tests', 'command:mine']
  const here = resolvePins(pins, leaves(listed))
  expect(here.map((p) => p.item !== null)).toEqual([true, true])
  // Another project, another branch without the command, or no file: the own command stays, the pin greys.
  const elsewhere = resolvePins(pins, leaves({ commands: [listed.commands[0]!] }))
  expect(elsewhere).toEqual([
    { pin: 'repo-command:tests', item: null },
    { pin: 'command:mine', item: { pin: 'command:mine' } }
  ])
})

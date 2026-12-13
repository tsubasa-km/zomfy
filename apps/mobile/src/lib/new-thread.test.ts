import { describe, expect, test } from 'bun:test'
import { MARINE_CREATURES, type ChatAgentInfo, type Folder } from '@zomfy/protocol'
import { catalogAgent, extras, initialPick, modelChoices, startableAgents, startPlace, threadOptionsFor, worktreeName } from './new-thread'

const agent = (id: ChatAgentInfo['id'], extra: Partial<ChatAgentInfo> = {}): ChatAgentInfo => ({
  id,
  label: id,
  status: 'ready',
  detail: null,
  accountVariable: null,
  command: null,
  envNames: [],
  ...extra
})

const catalog = {
  models: [{ value: 'gpt-6', name: 'GPT-6' }],
  model: { value: 'gpt-6', name: 'GPT-6' },
  efforts: [{ value: 'high', name: 'High' }],
  defaultEffort: 'medium',
  fastModes: [
    { value: 'off', name: 'Off' },
    { value: 'on', name: 'On' }
  ],
  defaultFastMode: 'off'
}

describe('a new thread from the phone', () => {
  test('the ready agents, Claude first', () => {
    const list = startableAgents([agent('codex'), agent('opencode', { status: 'missing' }), agent('claude'), agent('command-code')])
    expect(list.map((a) => a.id)).toEqual(['claude', 'codex', 'command-code'])
  })

  test("Claude's and Codex's models come from the catalog; the others' from their probed list", () => {
    expect(catalogAgent('codex')).toBe('codex')
    expect(catalogAgent('command-code')).toBeNull()
    expect(modelChoices(agent('codex'), catalog)).toEqual([{ value: 'gpt-6', name: 'GPT-6' }])
    expect(modelChoices(agent('command-code', { models: [{ id: 'deepseek', name: 'DeepSeek', description: null }] }), null)).toEqual([{ value: 'deepseek', name: 'DeepSeek' }])
    expect(modelChoices(undefined, null)).toEqual([])
  })

  test('the project’s defaults, or the host’s default model, are preselected', () => {
    const project = { threadDefaults: { codex: { model: 'gpt-6', effort: 'high', fastMode: 'on' } } }
    expect(initialPick(agent('codex'), project)).toEqual({ model: 'gpt-6', effort: 'high', fastMode: 'on' })
    expect(initialPick(agent('claude'), project)).toEqual({ model: null, effort: null, fastMode: null })
    expect(initialPick(agent('opencode', { defaultModel: 'muse' }), project)).toEqual({ model: 'muse', effort: null, fastMode: null })
  })

  test('efforts and Fast only where the model has them; untouched choices leave the defaults to the host', () => {
    expect(extras(catalog)).toEqual({ efforts: [{ value: 'high', name: 'High' }], fast: true })
    expect(extras({ ...catalog, fastModes: [] })).toEqual({ efforts: [{ value: 'high', name: 'High' }], fast: false })
    expect(extras(null)).toEqual({ efforts: [], fast: false })
    const pick = { model: 'gpt-6', effort: null, fastMode: 'on' }
    expect(threadOptionsFor(pick, false)).toBeUndefined()
    expect(threadOptionsFor(pick, true)).toBe(pick)
  })

  test('a git project starts in a worktree of its own unless it keeps threads in its main checkout', () => {
    const folders: Folder[] = [{ id: 'main', projectId: 'p', name: 'p', path: '/p', branch: 'main', isPrimary: true, createdAt: 0 }]
    expect(startPlace({ id: 'p', kind: 'git' }, folders)).toEqual({ worktree: true })
    expect(startPlace({ id: 'p', kind: 'git', newThreadWorktrees: false }, folders)).toEqual({ folderId: 'main' })
    expect(startPlace({ id: 'p', kind: 'folder' }, folders)).toEqual({ folderId: 'main' })
    expect(startPlace({ id: 'q', kind: 'folder' }, folders)).toBeNull()
  })

  test("a new worktree's name: the desktop's rule, an unused sea creature by folder name and path", () => {
    expect(worktreeName([], () => 0)).toBe(MARINE_CREATURES[0].toLowerCase())
    expect(worktreeName([{ path: 'C:\\work\\nautilus', name: 'x' }], () => 0)).toBe('seahorse')
    expect(worktreeName([{ path: '/w/y', name: 'Nautilus' }, { path: '/w/seahorse/', name: 'z' }], () => 0)).toBe('starfish')
    const all = MARINE_CREATURES.map((n) => ({ path: `/w/${n.toLowerCase()}`, name: n }))
    expect(worktreeName(all, () => 0)).toBe(`${MARINE_CREATURES[0].toLowerCase()}-2`)
  })
})

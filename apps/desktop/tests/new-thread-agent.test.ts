import { describe, expect, test } from 'bun:test'
import type { ChatAgentId } from '@zomfy/protocol'
import { openNewChatTab, openStartTab } from '../src/app/start-tabs'
import { newThreadStart, readChoices, startingAgent } from '../src/stores/new-thread-store'
import { setSetting } from '../src/stores/settings-store'
import { getStartTabs, setStartTab } from '../src/stores/start-tab-store'
import { storeReconciledLayout } from '../src/features/layout/model/tab-layout-store'
import { newWindowLayout } from '../src/features/layout/model/layout-groups'
import { WINDOW_TABS } from '@/lib/window-role'

// The agent a new thread starts with: the Settings default; a pick in the New thread composer or an
// agent's own entry in the "+" menu lasts for that tab only (docs/specs/project-panes.md, "The New
// thread tab", decided 2026-12-21).

describe('the agent a New thread tab starts with', () => {
  test('a pick in the composer lasts for its tab; the next New thread starts on the Settings default', () => {
    setSetting('defaultChatAgent', 'codex')
    storeReconciledLayout(WINDOW_TABS, newWindowLayout({ hostId: 'local', projectId: 'p1' }, ['s1'], 's1'))
    const tab = openStartTab()
    setStartTab(tab, { agent: 'opencode' })
    expect(getStartTabs()[tab]?.agent).toBe('opencode')
    expect(newThreadStart().agent).toBe('codex')
    expect(openStartTab()).toBe(tab)
    expect(getStartTabs()[tab]).not.toHaveProperty('agent')
    setSetting('defaultChatAgent', 'claude')
    expect(newThreadStart().agent).toBe('claude')
  })

  test('an agent remembered before is dropped from the save once; the other picks stay', () => {
    const saved = JSON.stringify({
      agent: { value: 'antigravity', over: 'claude' },
      permissionMode: { value: 'plan', over: 'auto' },
      model: 'opus',
      effort: 'high',
      agentModels: { codex: 'gpt-5' },
      codexFastMode: true
    })
    const { choices, stale } = readChoices(saved)
    expect(stale).toBe(true)
    expect(choices).not.toHaveProperty('agent')
    expect(choices).toEqual({ permissionMode: { value: 'plan', over: 'auto' }, model: 'opus', effort: 'high', agentModels: { codex: 'gpt-5' }, codexFastMode: true })
    expect(readChoices(JSON.stringify(choices)).stale).toBe(false)
    expect(readChoices(null)).toEqual({ choices: { permissionMode: null, model: null, effort: null, agentModels: {}, codexFastMode: false }, stale: false })
  })

  test("an agent's entry in the + menu starts it in that tab only, not in every later New thread", () => {
    setSetting('defaultChatAgent', 'codex')
    storeReconciledLayout(WINDOW_TABS, newWindowLayout({ hostId: 'local', projectId: 'p1' }, ['s1'], 's1'))

    const tab = openNewChatTab(null, 'antigravity')
    expect(newThreadStart().agent).toBe('codex')
    expect(getStartTabs()[tab]?.agent).toBe('antigravity')

    // New thread again, without an agent: the usual one.
    expect(openNewChatTab(null)).toBe(tab)
    expect(getStartTabs()[tab]).not.toHaveProperty('agent')
    expect(openNewChatTab(null, 'antigravity')).toBe(tab)
    expect(openStartTab()).toBe(tab)
    expect(getStartTabs()[tab]).not.toHaveProperty('agent')
  })

  test('an agent the host cannot run gives way to the Settings default, then Claude', () => {
    setSetting('defaultChatAgent', 'codex')
    const runs = (ready: ChatAgentId[]) => (id: ChatAgentId) => ready.includes(id)
    expect(startingAgent('antigravity', runs(['antigravity', 'codex']))).toBe('antigravity')
    expect(startingAgent('antigravity', runs(['codex']))).toBe('codex')
    expect(startingAgent('antigravity', runs([]))).toBe('claude')
    expect(startingAgent('claude', runs([]))).toBe('claude')
  })
})

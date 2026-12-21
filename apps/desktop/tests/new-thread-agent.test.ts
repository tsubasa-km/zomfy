import { describe, expect, test } from 'bun:test'
import type { ChatAgentId } from '@zomfy/protocol'
import { openNewChatTab, openStartTab } from '../src/app/start-tabs'
import { newThreadStart, startingAgent } from '../src/stores/new-thread-store'
import { setSetting } from '../src/stores/settings-store'
import { getStartTabs } from '../src/stores/start-tab-store'
import { storeReconciledLayout } from '../src/features/layout/model/tab-layout-store'
import { newWindowLayout } from '../src/features/layout/model/layout-groups'
import { WINDOW_TABS } from '@/lib/window-role'

// The agent a new thread starts with: the Settings default, unless the person picked another in the
// New thread composer; an agent's own entry in the "+" menu starts that agent once
// (docs/specs/panes-as-workspaces.md, "New chat").

describe('the agent a New thread tab starts with', () => {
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

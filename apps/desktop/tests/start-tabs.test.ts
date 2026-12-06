import { describe, expect, test } from 'bun:test'
import { openStartTab, startTabOf } from '../src/app/start-tabs'
import { getStartTabs, isStartTab } from '../src/stores/start-tab-store'
import { insertPane, layoutFor, storeReconciledLayout } from '../src/features/layout/model/tab-layout-store'
import { WINDOW_TABS } from '@/lib/window-role'
import { newWindowLayout } from '../src/features/layout/model/layout-groups'
import { leafGroupIds } from '../src/features/layout/model/layout-tree'

// Each pane may have one New thread tab, starting in the pane's project (docs/specs/project-panes.md, "The
// New thread tab"; plan leaf P10).

const p1 = { hostId: 'local', projectId: 'p1' }
const p2 = { hostId: 'local', projectId: 'p2' }
const startTabsIn = (groupId: string) => (layoutFor(WINDOW_TABS).groups[groupId]?.tabOrder ?? []).filter(isStartTab)

describe('New thread tabs', () => {
  test("the focused pane gets one, starting in the pane's project, and keeps it", () => {
    storeReconciledLayout(WINDOW_TABS, newWindowLayout(p1, ['s1'], 's1'))
    const [pane] = leafGroupIds(layoutFor(WINDOW_TABS).root)
    const id = openStartTab()
    expect(startTabsIn(pane!)).toEqual([id])
    expect(getStartTabs()[id]).toEqual({ workspaceId: null, project: p1 })
    expect(openStartTab()).toBe(id)
    expect(startTabsIn(pane!)).toEqual([id])
  })

  test('picking where it starts changes the same tab', () => {
    const [pane] = leafGroupIds(layoutFor(WINDOW_TABS).root)
    const id = openStartTab({ project: p2 })
    expect(startTabsIn(pane!)).toEqual([id])
    expect(getStartTabs()[id]).toEqual({ workspaceId: null, project: p2 })
    expect(openStartTab({ project: null })).toBe(id)
    expect(getStartTabs()[id]!.project).toBeNull()
  })

  test('another pane has a New thread tab of its own', () => {
    const [left] = leafGroupIds(layoutFor(WINDOW_TABS).root)
    insertPane(WINDOW_TABS, left!, 'right', { project: p2, tabIds: ['s2'], activeTabId: 's2' })
    const right = layoutFor(WINDOW_TABS).focusedGroupId
    const own = startTabOf(right)
    expect(own).not.toBe(startTabsIn(left!)[0])
    expect(getStartTabs()[own]).toEqual({ workspaceId: null, project: p2 })
  })
})

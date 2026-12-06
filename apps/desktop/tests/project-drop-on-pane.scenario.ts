import { describe, expect, test } from 'bun:test'
import { dropProjectOnPane } from '../src/app/pane-projects'
import { getProjectMemory, layoutFor, leafGroupIds, newWindowLayout, rememberProjectTabs, storeReconciledLayout } from '../src/features/layout'
import { WINDOW_TABS } from '../src/lib/window-role'

// A project card dropped on a pane switches the pane to it as the header menu does; on an edge a new split
// opens it (docs/specs/project-drag-to-panes.md, changed at the person's request 2026-12-07).

const p1 = { hostId: 'local', projectId: 'p1' }
const p2 = { hostId: 'local', projectId: 'p2' }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const panes = () => {
  const layout = layoutFor(WINDOW_TABS)
  return leafGroupIds(layout.root).map((id) => layout.groups[id]!)
}

describe('a project dropped on a pane', () => {
  test('on its middle the pane opens the project: its remembered tabs come in, other tabs stay', () => {
    storeReconciledLayout(WINDOW_TABS, newWindowLayout(p1, ['other'], 'other'))
    rememberProjectTabs({ project: p2, tabOrder: ['m1', 'm2'], activeTabId: 'm1' }, same)
    const [pane] = panes()
    dropProjectOnPane(pane!.id, p2, null)
    const [after] = panes()
    expect(after).toMatchObject({ id: pane!.id, project: p2, tabOrder: ['other', 'm1', 'm2'], activeTabId: 'm1' })
    expect(getProjectMemory().some((m) => same(m.project, p2))).toBe(false)
  })

  test("on the pane's own project nothing changes", () => {
    const before = layoutFor(WINDOW_TABS)
    dropProjectOnPane(panes()[0]!.id, p2, null)
    expect(layoutFor(WINDOW_TABS)).toBe(before)
  })

  test('on an edge a new split of the project opens there, with what it remembers', () => {
    rememberProjectTabs({ project: p1, tabOrder: ['k1'], activeTabId: 'k1' }, same)
    const [pane] = panes()
    dropProjectOnPane(pane!.id, p1, 'left')
    expect(panes().map((g) => [g.project, g.tabOrder])).toEqual([[p1, ['k1']], [p2, ['other', 'm1', 'm2']]])
    expect(layoutFor(WINDOW_TABS).focusedGroupId).toBe(panes()[0]!.id)
  })
})

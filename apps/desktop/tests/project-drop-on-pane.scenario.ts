import { describe, expect, test } from 'bun:test'
import { dropProjectOnPane, openProjectPane, switchPaneProject } from '../src/app/pane-projects'
import { getProjectMemory, layoutFor, leafGroupIds, newWindowLayout, rememberProjectTabs, restoreProjectMemory, storeReconciledLayout } from '../src/features/layout'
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
  test('on its middle the pane opens the project: all its tabs swap', () => {
    storeReconciledLayout(WINDOW_TABS, newWindowLayout(p1, ['other', 'start:1'], 'other'))
    rememberProjectTabs({ project: p2, tabOrder: ['m1', 'm2'], activeTabId: 'm1' }, same)
    const [pane] = panes()
    dropProjectOnPane(pane!.id, p2, null)
    const [after] = panes()
    expect(after).toMatchObject({ id: pane!.id, project: p2, tabOrder: ['m1', 'm2'], activeTabId: 'm1' })
    expect(getProjectMemory()).toEqual([{ project: p1, tabOrder: ['other', 'start:1'], activeTabId: 'other' }])
  })

  test("on the pane's own project nothing changes", () => {
    const before = layoutFor(WINDOW_TABS)
    dropProjectOnPane(panes()[0]!.id, p2, null)
    expect(layoutFor(WINDOW_TABS)).toBe(before)
  })

  test('on an edge a new split of the project opens there, with what it remembers', () => {
    const [pane] = panes()
    dropProjectOnPane(pane!.id, p1, { side: 'left', mode: 'half' })
    expect(panes().map((g) => [g.project, g.tabOrder])).toEqual([[p1, ['other', 'start:1']], [p2, ['m1', 'm2']]])
    expect(layoutFor(WINDOW_TABS).focusedGroupId).toBe(panes()[0]!.id)
  })
})

// A pane is its project's workplace (docs/specs/project-panes.md, "The model").
describe("a pane's project changes", () => {
  test('the whole set, New thread tab and other projects tabs included, comes back with its front tab', () => {
    restoreProjectMemory([])
    storeReconciledLayout(WINDOW_TABS, newWindowLayout(p1, ['a', 'of-docs', 'start:1'], 'start:1'))
    const id = panes()[0]!.id
    switchPaneProject(id, p2)
    expect(panes()[0]).toMatchObject({ project: p2, tabOrder: [], activeTabId: null })
    switchPaneProject(id, p1)
    expect(panes()[0]).toMatchObject({ project: p1, tabOrder: ['a', 'of-docs', 'start:1'], activeTabId: 'start:1' })
    expect(getProjectMemory()).toEqual([])
  })

  test('opening from the sidebar a project no pane has swaps the focused pane; one a pane has only takes the focus', () => {
    rememberProjectTabs({ project: p2, tabOrder: ['m1'], activeTabId: 'm1' }, same)
    // The thread that opened the project joins its remembered set, in front (docs/specs/project-opens-its-threads.md).
    openProjectPane(p2, 'new')
    expect(panes().map((g) => [g.project, g.tabOrder, g.activeTabId])).toEqual([[p2, ['m1', 'new'], 'new']])
    expect(getProjectMemory()).toEqual([{ project: p1, tabOrder: ['a', 'of-docs', 'start:1'], activeTabId: 'start:1' }])
    const docs = panes()[0]!.id
    dropProjectOnPane(docs, p1, { side: 'left', mode: 'half' })
    openProjectPane(p2, 'other')
    expect(layoutFor(WINDOW_TABS).focusedGroupId).toBe(docs)
    expect(panes().map((g) => g.tabOrder)).toEqual([['a', 'of-docs', 'start:1'], ['m1', 'new']])
  })
})

import { describe, expect, test } from 'bun:test'
import { newWindowLayout, onePane } from '../src/features/layout/model/layout-groups'
import { leafGroupIds } from '../src/features/layout/model/layout-tree'
import { layoutSplits } from '../src/lib/layout-key'
import type { WorkspaceLayout } from '../src/features/layout/model/tab-layout-store'

// The floating panel is one project pane that does not split (docs/specs/project-panes.md, "The floating
// panel"; plan leaf W6).

describe('the floating panel', () => {
  test("only a window's project panes split; the floating panel's layout, keyed by its folder, does not", () => {
    expect(layoutSplits('window')).toBe(true)
    expect(layoutSplits('pane-x')).toBe(true)
    expect(layoutSplits('ws-floating')).toBe(false)
  })

  test('a layout saved while it could split becomes one pane: every tab in reading order, the focused pane kept', () => {
    const left = newWindowLayout(null, ['a', 'b'], 'b')
    const right = newWindowLayout(null, ['c'], 'c')
    const [l] = leafGroupIds(left.root)
    const [r] = leafGroupIds(right.root)
    const split: WorkspaceLayout = {
      root: { type: 'split', direction: 'horizontal', first: { type: 'leaf', groupId: l! }, second: { type: 'leaf', groupId: r! } },
      groups: { ...left.groups, ...right.groups },
      focusedGroupId: r!
    }
    const one = onePane(split)
    expect(leafGroupIds(one.root)).toEqual([r!])
    expect(one.groups[r!]).toMatchObject({ tabOrder: ['a', 'b', 'c'], activeTabId: 'c' })
    expect(one.groups[r!]!.recentTabIds.at(-1)).toBe('c')
  })

  test('one pane stays as it is', () => {
    const layout = newWindowLayout(null, ['a'], 'a')
    expect(onePane(layout)).toBe(layout)
  })
})

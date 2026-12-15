import { describe, expect, test } from 'bun:test'
import { newWindowLayout, onePane } from '../src/features/layout/model/layout-groups'
import { leafGroupIds } from '../src/features/layout/model/layout-tree'
import { layoutSplits, tabsOpenInNewWindow } from '../src/lib/layout-key'
import type { WindowLayout } from '../src/features/layout/model/tab-layout-store'
import { upsertHost } from '../src/session-store'
import { LOCAL_HOST } from '../src/daemon/hosts'
import type { HarnessState } from '@zomfy/protocol'

// The floating panel is one project pane that does not split (docs/specs/project-panes.md, "The floating
// panel"; plan leaf W6).

describe('the floating panel', () => {
  test("only a window's project panes split; the floating panel's layout, keyed by its folder, does not", () => {
    expect(layoutSplits('window')).toBe(true)
    expect(layoutSplits('pane-x')).toBe(true)
    expect(layoutSplits('ws-floating')).toBe(false)
  })

  test("a window's tabs open in a new window; the floating panel's do not (decided 2026-12-15)", () => {
    upsertHost(LOCAL_HOST, { harness: { folders: [], floatingFolderId: 'ws-floating' } as unknown as HarnessState })
    expect(tabsOpenInNewWindow('ws-main')).toBe(true)
    expect(tabsOpenInNewWindow('window')).toBe(true)
    expect(tabsOpenInNewWindow('pane-x')).toBe(true)
    expect(tabsOpenInNewWindow('ws-floating')).toBe(false)
  })

  test('a layout saved while it could split becomes one pane: every tab in reading order, the focused pane kept', () => {
    const left = newWindowLayout(null, ['a', 'b'], 'b')
    const right = newWindowLayout(null, ['c'], 'c')
    const [l] = leafGroupIds(left.root)
    const [r] = leafGroupIds(right.root)
    const split: WindowLayout = {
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

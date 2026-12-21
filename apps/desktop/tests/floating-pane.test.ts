import { describe, expect, test } from 'bun:test'
import { newWindowLayout, onePane } from '../src/features/layout/model/layout-groups'
import { leafGroupIds } from '../src/features/layout/model/layout-tree'
import { layoutKeyOf, layoutSplits, ownFolderOf, tabsOpenInNewWindow } from '../src/lib/layout-key'
import type { WindowLayout } from '../src/features/layout/model/tab-layout-store'
import { floatingFolderId, inWindowTabs, isFloating, upsertHost } from '../src/session-store'
import { FLOATING_TABS } from '../src/lib/window-role'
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

  test('every host’s floating folder is the panel’s: its tabs live in the panel’s one layout, not the window’s', () => {
    upsertHost(LOCAL_HOST, { harness: { folders: [], floatingFolderId: 'floating-local' } as unknown as HarnessState })
    upsertHost('wsl:Ubuntu', { harness: { folders: [], floatingFolderId: 'floating-wsl' } as unknown as HarnessState })
    expect(isFloating('floating-local')).toBe(true)
    expect(isFloating('floating-wsl')).toBe(true)
    expect(isFloating('ws-main')).toBe(false)
    expect(inWindowTabs('floating-wsl')).toBe(false)
    expect(inWindowTabs('ws-main')).toBe(true)
    expect(layoutKeyOf('floating-local')).toBe(FLOATING_TABS)
    expect(layoutKeyOf('floating-wsl')).toBe(FLOATING_TABS)
    expect(layoutKeyOf('ws-main')).toBe('window')
    expect(layoutSplits(FLOATING_TABS)).toBe(false)
    expect(tabsOpenInNewWindow('floating-wsl')).toBe(false)
    // New thread, the agent button and the panel's own tools stay on this computer's.
    expect(floatingFolderId()).toBe('floating-local')
    expect(ownFolderOf(FLOATING_TABS)).toBe('floating-local')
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

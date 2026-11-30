import { expect, test } from 'bun:test'
import { compareDrawerTabs, drawerOrderAfterDrop } from '../src/components/tab-layout/drawer-order.ts'

// docs/specs/drawer-tabs.md

test('a drawer tab dropped along the row moves to the slot under the insertion bar', () => {
  // Index is the slot before the tab it lands in front of, counted with the dragged tab still there.
  expect(drawerOrderAfterDrop(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'a', 'c'])
  expect(drawerOrderAfterDrop(['a', 'b', 'c'], 'a', 3)).toEqual(['b', 'c', 'a'])
  expect(drawerOrderAfterDrop(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
  expect(drawerOrderAfterDrop(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'b', 'c'])
})

test('a tab from a pane joins the drawer at the slot, or last when dropped off the row', () => {
  expect(drawerOrderAfterDrop(['a', 'b'], 'x', 1)).toEqual(['a', 'x', 'b'])
  expect(drawerOrderAfterDrop(['a', 'b'], 'x', Number.MAX_SAFE_INTEGER)).toEqual(['a', 'b', 'x'])
  expect(drawerOrderAfterDrop([], 'x', 0)).toEqual(['x'])
})

test('drawer tabs keep their places; new ones follow in the order they were made', () => {
  const tabs = [
    { id: 'new2', createdAt: 5 },
    { id: 'second', rank: 1, createdAt: 1 },
    { id: 'new1', createdAt: 4 },
    { id: 'first', rank: 0, createdAt: 3 }
  ]
  expect(tabs.sort(compareDrawerTabs).map((t) => t.id)).toEqual(['first', 'second', 'new1', 'new2'])
})

import { describe, expect, test } from 'bun:test'
import { ratioAt, rectStyle, SEAM_PX, splitRects, toPx, withRatio } from '../src/components/tab-layout/split-rects.ts'
import { firstShownBlock } from '../src/components/native-chat/transcript-blocks.ts'
import type { LayoutNode } from '../src/stores/tab-layout-store.ts'

const leaf = (groupId: string): LayoutNode => ({ type: 'leaf', groupId })
const split = (direction: 'horizontal' | 'vertical', first: LayoutNode, second: LayoutNode, ratio?: number): LayoutNode => ({
  type: 'split',
  direction,
  first,
  second,
  ratio
})

describe('flat split layout', () => {
  test('one pane fills the area', () => {
    const { panes, seams } = splitRects(leaf('a'))
    expect(seams).toEqual([])
    expect(rectStyle(panes[0]!.rect)).toEqual({ left: '0%', top: '0%', width: '100%', height: '100%' })
  })

  test('two panes side by side share what the seam leaves', () => {
    const { panes, seams } = splitRects(split('horizontal', leaf('a'), leaf('b'), 0.25))
    const [a, b] = panes.map((p) => p.rect)
    // In an 806 px area: 200 px, the 6 px seam, 600 px.
    expect(toPx(a!.width, 806)).toBe(200)
    expect(toPx(seams[0]!.rect.left, 806)).toBe(200)
    expect(toPx(b!.left, 806)).toBe(206)
    expect(toPx(b!.width, 806)).toBe(600)
    expect(toPx(b!.height, 500)).toBe(500)
    expect(seams[0]!.path).toBe('')
  })

  test('nested splits name their paths as setSplitRatio takes them and fill the area exactly', () => {
    const tree = split('horizontal', split('vertical', leaf('a'), leaf('d')), split('vertical', leaf('b'), leaf('c'), 0.3))
    const { panes, seams } = splitRects(tree)
    expect(panes.map((p) => p.groupId)).toEqual(['a', 'd', 'b', 'c'])
    expect(seams.map((s) => s.path).sort()).toEqual(['', 'first', 'second'])
    const c = panes.find((p) => p.groupId === 'c')!.rect
    // The bottom-right pane ends at the area's corner.
    expect(toPx(c.left, 1000) + toPx(c.width, 1000)).toBeCloseTo(1000)
    expect(toPx(c.top, 600) + toPx(c.height, 600)).toBeCloseTo(600)
    expect(toPx(c.height, 600)).toBeCloseTo((600 - SEAM_PX) * 0.7)
  })

  test('a drag sets the ratio of its own split only, within bounds', () => {
    const tree = split('horizontal', leaf('a'), split('vertical', leaf('b'), leaf('c'), 0.4))
    const moved = withRatio(tree, 'second', 0.6)
    expect(moved.type === 'split' && moved.ratio).toBeUndefined()
    expect(moved.type === 'split' && moved.second.type === 'split' && moved.second.ratio).toBe(0.6)
    expect(ratioAt(100 + 3 + 0.5 * 594, 100, 600)).toBeCloseTo(0.5)
    expect(ratioAt(0, 100, 600)).toBe(0.15)
    expect(ratioAt(10_000, 100, 600)).toBe(0.85)
  })
})

describe('a long chat mounts from its end', () => {
  test('it starts with its last three blocks of 25 rows, on a block boundary', () => {
    expect(firstShownBlock(0)).toBe(0)
    expect(firstShownBlock(60)).toBe(0)
    expect(firstShownBlock(75)).toBe(0)
    expect(firstShownBlock(76)).toBe(25)
    expect(firstShownBlock(2404)).toBe(2350)
  })
})

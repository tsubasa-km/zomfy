import { describe, expect, test } from 'bun:test'
import { hintRects } from '../src/components/tab-layout/drop-hint'
import { splitRects, toPx } from '../src/components/tab-layout/split-rects'
import { appendRight, equalRowAt, inEqualRow, insertBeside, removeLeaf, rowAsPanes, rowShares, setRatioAt, type LayoutNode, type SplitDirection } from '../src/features/layout/model/layout-tree'

// How a new pane shares the space (docs/specs/splitting-panes.md).

const leaf = (groupId: string): LayoutNode => ({ type: 'leaf', groupId })
const split = (direction: SplitDirection) => (first: LayoutNode | string, second: LayoutNode | string, ratio = 0.5): LayoutNode => ({
  type: 'split',
  direction,
  first: typeof first === 'string' ? leaf(first) : first,
  second: typeof second === 'string' ? leaf(second) : second,
  ratio
})
const row = split('horizontal')
const col = split('vertical')
/** Each pane's width x height in an area of 1200 by 600 px, the seams left out. */
const sizes = (root: LayoutNode | null) =>
  Object.fromEntries(splitRects(root!).panes.map((p) => [p.groupId, `${Math.round(toPx(p.rect.width, 1200))}x${Math.round(toPx(p.rect.height, 600))}`]))
const shares = (root: LayoutNode, direction: SplitDirection = 'horizontal') => rowShares(root, direction).map((s) => Math.round(s * 100))

describe('the outer edge: the whole row becomes equal', () => {
  test('thirds to the pixel, whichever way the row is nested', () => {
    const third = { A: '396x600', B: '396x600', C: '396x600' }
    expect(sizes(insertBeside(row('A', 'B'), 'B', 'C', 'right', 'equal'))).toEqual(third)
    expect(sizes(insertBeside(row('A', 'B'), 'A', 'C', 'right', 'equal'))).toEqual(third)
    expect(sizes(insertBeside(row('A', 'B', 0.8), 'A', 'C', 'left', 'equal'))).toEqual(third)
  })

  test('a fourth into a row nested on both sides', () => {
    expect(shares(insertBeside(row('A', row('B', 'C', 0.7), 0.2), 'B', 'D', 'left', 'equal'))).toEqual([25, 25, 25, 25])
    expect(shares(insertBeside(row(row('A', 'B'), row('C', 'D')), 'D', 'E', 'right', 'equal'))).toEqual([20, 20, 20, 20, 20])
  })

  test('a column is one share of the row, and keeps its own sizes', () => {
    const tree = insertBeside(row('A', col('B', 'C', 0.25)), 'A', 'N', 'right', 'equal')
    expect(shares(tree)).toEqual([33, 33, 33])
    expect(sizes(tree)).toMatchObject({ A: '396x600', N: '396x600', B: '396x149', C: '396x446' })
  })

  test('a pane of that column joins the row beside the whole column, the column above or below', () => {
    const tree = row('A', col('B', 'C'))
    expect(sizes(insertBeside(tree, 'C', 'N', 'right', 'equal'))).toMatchObject({ A: '396x600', N: '396x600', C: '396x297' })
    expect(sizes(insertBeside(tree, 'C', 'N', 'down', 'equal'))).toEqual({ A: '597x600', B: '597x196', C: '597x196', N: '597x196' })
  })

  test('only the nearest row changes', () => {
    const tree = row('A', col(row('B', 'C', 0.3), 'D', 0.4), 0.8)
    const next = insertBeside(tree, 'C', 'N', 'right', 'equal')
    expect(shares(next)).toEqual([80, 20])
    expect(rowShares((next as any).second.first, 'horizontal').map((s) => Math.round(s * 100))).toEqual([33, 33, 33])
  })

  test('with no row to join, half and half', () => {
    expect(sizes(insertBeside(row('A', 'B', 0.7), 'A', 'N', 'down', 'equal'))).toMatchObject({ A: '836x297', N: '836x297', B: '358x600' })
    expect(shares(insertBeside(leaf('A'), 'A', 'B', 'right', 'equal'))).toEqual([50, 50])
  })
})

test('the ring: only that pane is halved', () => {
  expect(shares(insertBeside(row('A', 'B'), 'B', 'C', 'right', 'half'))).toEqual([50, 25, 25])
  expect(shares(insertBeside(row('A', row('B', 'C'), 1 / 3), 'A', 'D', 'left', 'half'))).toEqual([17, 17, 33, 33])
})

describe('without dragging', () => {
  test('an equal row stays equal', () => {
    expect(shares(insertBeside(row('A', 'B'), 'B', 'C', 'right', 'auto'))).toEqual([33, 33, 33])
    expect(shares(insertBeside(row('A', row('B', 'C'), 1 / 3), 'A', 'D', 'right', 'auto'))).toEqual([25, 25, 25, 25])
  })

  test('in a resized row only the split pane is halved, its equal neighbours too', () => {
    expect(shares(insertBeside(row('A', 'B', 0.6), 'B', 'C', 'right', 'auto'))).toEqual([60, 20, 20])
    expect(shares(insertBeside(row('A', row('B', 'C'), 0.6), 'C', 'D', 'right', 'auto'))).toEqual([60, 20, 10, 10])
  })

  test('across the row, and for a pane of a column, the pane itself is halved', () => {
    expect(sizes(insertBeside(row('A', 'B'), 'B', 'C', 'down', 'auto'))).toEqual({ A: '597x600', B: '597x297', C: '597x297' })
    expect(sizes(insertBeside(row('A', col('B', 'C')), 'C', 'N', 'right', 'auto'))).toMatchObject({ A: '597x600', B: '597x297', C: '296x297', N: '296x297' })
  })

  test('at the right end of everything', () => {
    expect(shares(appendRight(row('A', 'B'), 'C'))).toEqual([33, 33, 33])
    expect(shares(appendRight(row('A', 'B', 0.8), 'C'))).toEqual([40, 10, 50])
  })
})

describe('closing a pane', () => {
  const thirds = row('A', row('B', 'C'), 1 / 3)
  test('the rest of an equal row stays equal', () => {
    for (const id of ['A', 'B', 'C']) expect(shares(removeLeaf(thirds, id)!)).toEqual([50, 50])
    const four = row(row('A', 'B'), row('C', 'D'))
    for (const id of ['A', 'B', 'C', 'D']) expect(shares(removeLeaf(four, id)!)).toEqual([33, 33, 33])
  })

  test('in a resized row its neighbour takes the space', () => {
    expect(shares(removeLeaf(row('A', row('B', 'C'), 0.6), 'B')!)).toEqual([60, 40])
  })

  test("a column's pane leaves the row around it as it is", () => {
    expect(sizes(removeLeaf(row('A', col('B', 'C'), 0.7), 'C'))).toEqual({ A: '836x600', B: '358x600' })
    expect(sizes(removeLeaf(col(row('A', 'B', 0.7), 'C'), 'C'))).toEqual({ A: '836x600', B: '358x600' })
  })

  test('the last pane, and a pane that is not there', () => {
    expect(removeLeaf(leaf('A'), 'A')).toBeNull()
    expect(removeLeaf(thirds, 'X')).toBe(thirds)
  })
})

test("a divider's double-click: its row equal, from whichever split, nothing else", () => {
  const tree = row(row('A', 'B', 0.9), col('C', 'D', 0.8), 0.2)
  for (const path of [[], ['first']]) {
    const next = equalRowAt(tree, path)
    expect(shares(next)).toEqual([33, 33, 33])
    expect((next as any).second.ratio).toBe(0.8)
  }
  expect((equalRowAt(tree, ['second']) as any).second.ratio).toBe(0.5)
  expect((equalRowAt(tree, ['second']) as any).ratio).toBe(0.2)
})

test('whether a pane stands in an equal row', () => {
  const tree = row('A', col('B', 'C', 0.3))
  expect([inEqualRow(tree, 'A', 'horizontal'), inEqualRow(tree, 'A', 'vertical'), inEqualRow(tree, 'B', 'vertical'), inEqualRow(leaf('A'), 'A', 'horizontal')]).toEqual([true, false, false, false])
  expect(inEqualRow(setRatioAt(tree, [], 0.6), 'A', 'horizontal')).toBe(false)
})

test('a row drawn as its shares', () => {
  expect(rowAsPanes(row('A', col('B', 'C')), 'A', 'horizontal').shares).toEqual(['A', 'B'])
  expect(rowAsPanes(row('A', col('B', 'C')), 'A', 'horizontal').root).toEqual(row('A', 'B'))
})

describe('the highlight is the result', () => {
  const tree = row('A', 'B')
  const marks = (target: Parameters<typeof hintRects>[1]['target'], closing: string | null = null) => hintRects(tree, { target, closing }).map((m) => [m.id, m.taken, m.style.left])
  test('the pane, its half, or the whole row with the new pane taken', () => {
    expect(marks({ kind: 'move', groupId: 'B' })).toEqual([['B', true, 'calc(50% + 3px)']])
    expect(marks({ kind: 'split', groupId: 'B', side: 'right', mode: 'half' })).toEqual([['new-pane', true, 'calc(75% + 3px)']])
    expect(marks({ kind: 'split', groupId: 'B', side: 'right', mode: 'equal' }).map(([id, taken]) => [id, taken])).toEqual([['A', false], ['B', false], ['new-pane', true]])
  })

  test('with the pane its last tab leaves already closed', () => {
    expect(marks({ kind: 'split', groupId: 'B', side: 'right', mode: 'equal' }, 'A').map(([id]) => id)).toEqual(['B', 'new-pane'])
  })
})

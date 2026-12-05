import { describe, expect, test } from 'bun:test'
import {
  BLOCK_GAP_PX,
  ESTIMATED_BLOCK_PX,
  blockOf,
  blocksInView,
  covers,
  BlockHeights,
  lastBlock,
  renderedBlocks
} from '../src/components/native-chat/transcript-window.ts'
import { findMatches, rowFindText } from '../src/components/native-chat/use-native-chat-find.ts'
import type { TranscriptRowModel } from '../src/components/native-chat/native-chat-transcript-model.ts'

// docs/specs/light-long-threads.md, option B: only the blocks near the view are rendered.

describe('which blocks a transcript renders', () => {
  test('rows fall in blocks of 25', () => {
    expect(blockOf(0)).toBe(0)
    expect(blockOf(24)).toBe(0)
    expect(blockOf(25)).toBe(25)
    expect(lastBlock(0)).toBe(0)
    expect(lastBlock(4002)).toBe(4000)
  })

  test('a block never measured is the average of the measured ones, else the estimate, fixed once asked', () => {
    const heights = new BlockHeights()
    expect(heights.heightOf(0)).toBe(ESTIMATED_BLOCK_PX)
    heights.measure(25, 1000)
    heights.measure(50, 2000)
    expect(heights.heightOf(75)).toBe(1500)
    // Asked once, a block keeps its estimate however the average moves, until it is measured.
    heights.measure(100, 9000)
    expect(heights.heightOf(0)).toBe(ESTIMATED_BLOCK_PX)
    expect(heights.heightOf(75)).toBe(1500)
    heights.measure(0, 700)
    expect(heights.heightOf(0)).toBe(700)
  })

  test('at the bottom of a chat that just opened, the view is its last blocks (the tail is not left blank)', () => {
    // A 100-block chat opens with its last two blocks rendered and the other 98 as one empty box, whose
    // height is taken before anything is measured; then the two blocks are laid out, much taller.
    const heights = new BlockHeights()
    const count = 100 * 25
    let box = 0
    for (let start = 0; start < 98 * 25; start += 25) box += heights.heightOf(start) + (start > 0 ? BLOCK_GAP_PX : 0)
    heights.measure(98 * 25, 5000)
    heights.measure(99 * 25, 5000)
    const offset = 60
    const height = 600
    const scrollHeight = offset + box + BLOCK_GAP_PX + 5000 + BLOCK_GAP_PX + 5000
    const layout = { count, heightOf: (start: number) => heights.heightOf(start), offset }
    expect(blocksInView(layout, scrollHeight - height, height, height)).toEqual({ from: 99 * 25, to: 99 * 25 })
  })

  test('the blocks within the margin of the view, from the measured heights', () => {
    // Ten blocks of 1000 px with the column's gap between them, starting at 40 px.
    const layout = { count: 250, heightOf: () => 1000, offset: 40 }
    const step = 1000 + BLOCK_GAP_PX
    // The view inside the fifth block, a margin of half a block either way: it reaches into the
    // fourth block above and the sixth below.
    expect(blocksInView(layout, 40 + 4 * step + 100, 600, 500)).toEqual({ from: 75, to: 125 })
    // At the bottom of the transcript: the last blocks.
    expect(blocksInView(layout, 40 + 10 * step - 800, 800, 800)).toEqual({ from: 200, to: 225 })
    // A view past everything still renders the last block.
    expect(blocksInView(layout, 100_000, 800, 0)).toEqual({ from: 225, to: 225 })
  })

  test('rendered: the view widened by a block each way, and the kept ranges on their own', () => {
    const blocks = renderedBlocks({ from: 100, to: 125 }, 250, [{ from: 0, to: 25 }, null])
    expect([...blocks].sort((a, b) => a - b)).toEqual([0, 25, 75, 100, 125, 150])
    expect([...renderedBlocks({ from: 0, to: 0 }, 30, [])].sort((a, b) => a - b)).toEqual([0, 25])
    expect(covers({ from: 50, to: 150 }, { from: 75, to: 100 })).toBe(true)
    expect(covers({ from: 50, to: 150 }, { from: 25, to: 100 })).toBe(false)
  })
})

describe('find counts matches in the rows, not the DOM', () => {
  const rows = [
    { kind: 'user', item: { kind: 'user', text: 'Fix the cart total' } },
    { kind: 'thought', text: 'the cart is in src/cart.ts' },
    { kind: 'agent', text: 'Changed **cart** and the cart test.' },
    { kind: 'tools', tools: [] },
    { kind: 'notice', text: 'Cart saved' }
  ] as unknown as TranscriptRowModel[]

  test('what each row shows is searched; folded rows are not', () => {
    expect(rowFindText(rows[0]!)).toBe('Fix the cart total')
    expect(rowFindText(rows[1]!)).toBe('')
    expect(rowFindText(rows[3]!)).toBe('')
  })

  test('every match in order, with which of its row it is', () => {
    expect(findMatches(rows, 'CART')).toEqual([
      { row: 0, nth: 0 },
      { row: 2, nth: 0 },
      { row: 2, nth: 1 },
      { row: 4, nth: 0 }
    ])
    expect(findMatches(rows, '')).toEqual([])
  })
})

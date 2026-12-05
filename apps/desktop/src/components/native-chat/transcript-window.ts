// Which of a transcript's blocks are rendered (docs/specs/light-long-threads.md, option B): those
// within a margin of the view, those a selection spans, and the one holding find's active match. The
// others stand in as empty boxes of their last measured height (an estimate before that), so the
// scrollbar and scroll positions stay as they would be with every row rendered.

import { BLOCK_ROWS } from './transcript-blocks'

/** Space between two blocks: the transcript column's gap (gap-5). */
export const BLOCK_GAP_PX = 20
/** A block never laid out yet is taken to be this tall (as contain-intrinsic-size guessed before). */
export const ESTIMATED_BLOCK_PX = 1500

/** A range of block starts, both ends included: the blocks of rows `from` … `to + BLOCK_ROWS - 1`. */
export type BlockRange = { from: number; to: number }

/** The start of the block holding row `index`. */
export function blockOf(index: number): number {
  return Math.floor(index / BLOCK_ROWS) * BLOCK_ROWS
}

/** The start of a transcript's last block; 0 for none. */
export function lastBlock(count: number): number {
  return count === 0 ? 0 : blockOf(count - 1)
}

export interface Layout {
  /** Rows in the transcript. */
  count: number
  /** A block's height as its empty box stands it in (BlockHeights.heightOf). */
  heightOf: (start: number) => number
  /** Where the first block starts, in the scroller's content (what is above it: padding, header). */
  offset: number
}

/**
 * Block heights as the empty boxes stand them in: measured, else an estimate fixed for that block the
 * first time it is asked for. The boxes are rendered with these heights and the view is computed from
 * them, so the two agree however the estimate for blocks not yet seen moves as others are measured (a
 * moving estimate put the view at blocks far from where the scroll position really was, leaving the
 * tail of a long chat blank).
 */
export class BlockHeights {
  private readonly measured = new Map<number, number>()
  private readonly guessed = new Map<number, number>()
  private sum = 0

  heightOf(start: number): number {
    const measured = this.measured.get(start)
    if (measured !== undefined) return measured
    let guess = this.guessed.get(start)
    if (guess === undefined) {
      guess = this.measured.size === 0 ? ESTIMATED_BLOCK_PX : this.sum / this.measured.size
      this.guessed.set(start, guess)
    }
    return guess
  }

  measure(start: number, height: number): void {
    this.sum += height - (this.measured.get(start) ?? 0)
    this.measured.set(start, height)
    this.guessed.delete(start)
  }
}

/**
 * The blocks to render for a view of the scroller's content from `top` to `top + height`: every block
 * that reaches within `margin` of it. At least the last block is rendered, as where a chat opens.
 */
export function blocksInView(layout: Layout, top: number, height: number, margin: number): BlockRange {
  const last = lastBlock(layout.count)
  if (layout.count === 0) return { from: 0, to: 0 }
  const low = top - margin
  const high = top + height + margin
  let y = layout.offset
  let from = -1
  let to = -1
  for (let start = 0; start <= last; start += BLOCK_ROWS) {
    const h = layout.heightOf(start)
    if (y + h >= low && y <= high) {
      if (from === -1) from = start
      to = start
    } else if (y > high) break
    y += h + BLOCK_GAP_PX
  }
  if (from === -1) return { from: last, to: last }
  return { from, to }
}

/** Whether `inner` lies inside `outer`. */
export function covers(outer: BlockRange, inner: BlockRange): boolean {
  return inner.from >= outer.from && inner.to <= outer.to
}

/**
 * The blocks rendered: the view's (widened by one block each way, so a small scroll does not render
 * again), and the ranges that must stay (a selection, find's active match), each its own run.
 */
export function renderedBlocks(view: BlockRange, count: number, keep: readonly (BlockRange | null)[]): Set<number> {
  const last = lastBlock(count)
  const out = new Set<number>()
  const add = (from: number, to: number) => {
    for (let start = Math.max(0, from); start <= Math.min(last, to); start += BLOCK_ROWS) out.add(start)
  }
  add(view.from - BLOCK_ROWS, view.to + BLOCK_ROWS)
  for (const range of keep) if (range) add(range.from, range.to)
  return out
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BLOCK_ROWS } from './transcript-blocks'
import {
  BLOCK_GAP_PX,
  blockOf,
  blocksInView,
  covers,
  BlockHeights,
  lastBlock,
  renderedBlocks,
  type BlockRange
} from './transcript-window'

/** Blocks a transcript renders before it has a view to measure: its last two, where a chat opens. */
const FIRST_BLOCKS = 2
/** How far beyond the view blocks are rendered: a scroll this long lands on rows already there. */
const MARGIN_SCREENS = 1

/** The attribute every block and every empty box carries: the start of its (first) block. */
export const BLOCK_AT = 'data-native-chat-block-at'

export interface TranscriptWindow {
  /** The block starts rendered; every other block is an empty box. */
  rendered: ReadonlySet<number>
  /** A block's height for its empty box: measured, else estimated. */
  heightOf: (start: number) => number
  /** A rendered block's height, as laid out. */
  measure: (start: number, height: number) => void
  /** Brings row `index` into view: rendered first if it is not, then scrolled to its top. */
  revealRow: (index: number) => void
}

function initial(count: number): Set<number> {
  const out = new Set<number>()
  if (count === 0) return out
  for (let start = lastBlock(count), n = 0; start >= 0 && n < FIRST_BLOCKS; start -= BLOCK_ROWS, n++) out.add(start)
  return out
}

function same(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

/** The block start of the block or box holding `node`, from its attribute; null outside any. */
function blockAt(node: Node | null): number | null {
  const element = node instanceof Element ? node : node?.parentElement
  const value = element?.closest(`[${BLOCK_AT}]`)?.getAttribute(BLOCK_AT)
  return value == null ? null : Number(value)
}

/**
 * The blocks a selection in this transcript spans, so they stay rendered while it lasts: a selection is
 * never cut by a block leaving the view (docs/specs/light-long-threads.md, decision 2). A boundary
 * outside the transcript stands for its first or last block.
 */
function selectedBlocks(column: HTMLElement, count: number): BlockRange | null {
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!range.intersectsNode(column)) return null
  const last = lastBlock(count)
  const edge = (node: Node, atStart: boolean): number => {
    if (column.contains(node)) return blockAt(node) ?? (atStart ? 0 : last)
    // Outside: before the transcript, around it (an ancestor), or after it.
    const position = column.compareDocumentPosition(node)
    if (position & Node.DOCUMENT_POSITION_CONTAINS) return atStart ? 0 : last
    return position & Node.DOCUMENT_POSITION_PRECEDING ? 0 : last
  }
  const a = edge(range.startContainer, true)
  const b = edge(range.endContainer, false)
  return { from: Math.min(a, b), to: Math.max(a, b) }
}

/**
 * Which blocks of a transcript are rendered (option B of docs/specs/light-long-threads.md): those within a
 * screen of the view, the ones a selection spans and the one holding `focusRow` (find's active match).
 * Changing them keeps the block at the view's top where it was on screen, since the scroller does no
 * scroll anchoring of its own. A transcript out of sight keeps what it had.
 */
export function useTranscriptWindow(
  scrollRef: React.RefObject<HTMLElement | null>,
  columnRef: React.RefObject<HTMLElement | null>,
  count: number,
  focusRow: number,
  shown: boolean
): TranscriptWindow {
  const heights = useRef(new BlockHeights())
  const [rendered, setRendered] = useState<ReadonlySet<number>>(() => initial(count))
  const view = useRef<BlockRange | null>(null)
  const selected = useRef<BlockRange | null>(null)
  const reveal = useRef<number | null>(null)
  // The block at the view's top before the blocks change, and the scroll position it was taken at.
  const anchor = useRef<{ start: number; top: number; scrollTop: number } | null>(null)
  const lastCount = useRef(count)
  const countRef = useRef(count)
  countRef.current = count
  const focusRef = useRef(focusRow)
  focusRef.current = focusRow

  // A transcript that loaded after mounting starts from its last blocks.
  if (count > 0 && rendered.size === 0) setRendered(initial(count))

  const offsetOf = useCallback((): number => {
    const scroller = scrollRef.current
    const first = scroller?.querySelector(`[${BLOCK_AT}="0"]`)
    if (!scroller || !first) return 0
    return first.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
  }, [scrollRef])

  const update = useCallback(
    (force = false) => {
      const scroller = scrollRef.current
      const n = countRef.current
      if (!scroller || n === 0 || scroller.clientHeight === 0) return
      // The rendered blocks as laid out now: a resize or late growth may not have been observed yet.
      for (const element of scroller.querySelectorAll<HTMLElement>(`[${BLOCK_AT}]:not([data-native-chat-block-space])`)) {
        heights.current.measure(Number(element.getAttribute(BLOCK_AT)), element.getBoundingClientRect().height)
      }
      const layout = { count: n, heightOf: (start: number) => heights.current.heightOf(start), offset: offsetOf() }
      const next = blocksInView(layout, scroller.scrollTop, scroller.clientHeight, scroller.clientHeight * MARGIN_SCREENS)
      const focus = focusRef.current >= 0 ? { from: blockOf(focusRef.current), to: blockOf(focusRef.current) } : null
      const revealing = reveal.current !== null ? { from: blockOf(reveal.current), to: blockOf(reveal.current) } : null
      if (!force && view.current && covers(view.current, next) && !revealing) return
      // The first rendered block in view, to keep it where it is on screen once the blocks change. Not an
      // empty box: the part of one above the view may turn into blocks of other heights.
      const top = scroller.getBoundingClientRect().top
      for (const element of scroller.querySelectorAll<HTMLElement>(`[${BLOCK_AT}]:not([data-native-chat-block-space])`)) {
        const rect = element.getBoundingClientRect()
        if (rect.bottom > top) {
          anchor.current = { start: Number(element.getAttribute(BLOCK_AT)), top: rect.top, scrollTop: scroller.scrollTop }
          break
        }
      }
      view.current = { from: next.from - BLOCK_ROWS, to: next.to + BLOCK_ROWS }
      const blocks = renderedBlocks(next, n, [selected.current, focus, revealing])
      setRendered((current) => (same(current, blocks) ? current : blocks))
    },
    [scrollRef, offsetOf]
  )

  // Blocks changed: the one that was at the view's top goes back where it was on screen.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const kept = anchor.current
    anchor.current = null
    // Unless something else scrolled meanwhile (a transcript followed to its bottom, a jump): then that
    // position stands.
    if (scroller && kept && Math.abs(scroller.scrollTop - kept.scrollTop) <= 1) {
      const element = scroller.querySelector(`[${BLOCK_AT}="${kept.start}"]`)
      if (element) scroller.scrollTop += element.getBoundingClientRect().top - kept.top
    }
    // A row asked for: now rendered, scrolled to its top.
    const index = reveal.current
    const row = index === null ? null : scroller?.querySelector(`[data-native-chat-row="${index}"] > *`)
    if (scroller && row) {
      reveal.current = null
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16
    }
  }, [rendered, scrollRef])

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller || !shown) return
    let frame = 0
    const later = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        update()
      })
    }
    update(true)
    scroller.addEventListener('scroll', later, { passive: true })
    const resized = new ResizeObserver(later)
    resized.observe(scroller)
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
      scroller.removeEventListener('scroll', later)
    }
  }, [scrollRef, shown, update])

  // New rows (a streamed turn) or a new active match: the view is computed again. A transcript that has
  // just loaded keeps its last blocks: it is about to be taken to its bottom, where the view is computed.
  useLayoutEffect(() => {
    const loaded = lastCount.current === 0 && count > 0
    lastCount.current = count
    if (!loaded) update(true)
  }, [count, focusRow, update])

  useEffect(() => {
    const onSelection = () => {
      const column = columnRef.current
      const next = column ? selectedBlocks(column, countRef.current) : null
      const was = selected.current
      if (next?.from === was?.from && next?.to === was?.to) return
      selected.current = next
      if (next && was && covers(was, next)) return
      update(true)
    }
    document.addEventListener('selectionchange', onSelection)
    return () => document.removeEventListener('selectionchange', onSelection)
  }, [columnRef, update])

  const heightOf = useCallback((start: number) => heights.current.heightOf(start), [])
  const measure = useCallback((start: number, height: number) => heights.current.measure(start, height), [])
  const revealRow = useCallback(
    (index: number) => {
      const scroller = scrollRef.current
      if (!scroller) return
      const row = scroller.querySelector(`[data-native-chat-row="${index}"] > *`)
      if (row) {
        scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16
        return
      }
      // Not rendered: go to where its block stands, render it there, then to the row itself.
      const start = blockOf(index)
      let y = offsetOf()
      for (let b = 0; b < start; b += BLOCK_ROWS) y += heightOf(b) + BLOCK_GAP_PX
      reveal.current = index
      scroller.scrollTop = y
      update(true)
    },
    [scrollRef, offsetOf, heightOf, update]
  )

  return { rendered, heightOf, measure, revealRow }
}

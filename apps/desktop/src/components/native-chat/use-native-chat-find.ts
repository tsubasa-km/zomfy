import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { mentionsToPlainText } from '@zomfy/protocol'
import type { TranscriptRowModel } from './native-chat-transcript-model'

// Must match the ::highlight() selectors in native-chat-find.css.
const MATCH = 'native-chat-find-match'
const ACTIVE = 'native-chat-find-active-match'
/** Row chrome that only shows on hover (copy, rewind): skipped so counts never follow the mouse. */
const SKIPPED = '.sr-only, [hidden], [data-native-chat-find-skip]'
/** Frames to wait for a match's row to render before painting it anyway without its range. */
const PAINT_TRIES = 6

function highlights(): HighlightRegistry | null {
  return typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null
}

function findRanges(root: Element, query: string): Range[] {
  const needle = query.toLowerCase()
  const ranges: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest(SKIPPED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.toLowerCase() ?? ''
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + needle.length)
      ranges.push(range)
    }
  }
  return ranges
}

/**
 * What a row shows that find can match: the prompt and reply text, notices, an approval's outcome, a
 * task list. Folded rows (a tool run, thinking) show a summary only and are left out.
 */
export function rowFindText(row: TranscriptRowModel): string {
  switch (row.kind) {
    case 'user':
      return mentionsToPlainText(row.item.text)
    case 'agent':
      return mentionsToPlainText(row.text)
    case 'notice':
      return row.text
    case 'decision':
      return row.title
    case 'background':
      return row.summary
    case 'tasks':
      return row.list.tasks.map((task) => task.content).join('\n')
    default:
      return ''
  }
}

/** Every match of `query` in the rows, in order: the row and which of that row's matches it is. */
export function findMatches(rows: readonly TranscriptRowModel[], query: string): { row: number; nth: number }[] {
  const needle = query.toLowerCase()
  const out: { row: number; nth: number }[] = []
  if (!needle) return out
  rows.forEach((row, index) => {
    const text = rowFindText(row).toLowerCase()
    let nth = 0
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) out.push({ row: index, nth: nth++ })
  })
  return out
}

export type NativeChatFind = {
  open: boolean
  query: string
  matchCount: number
  activeIndex: number
  /** The row of the active match, kept rendered by the transcript; -1 for none. */
  activeRow: number
  setQuery: (query: string) => void
  show: () => void
  close: () => void
  step: (direction: 1 | -1) => void
}

/**
 * Find over the chat transcript. Matches are counted in the rows themselves, not in the DOM, since only
 * the rows near the view are rendered (docs/specs/light-long-threads.md); the active match's row is
 * brought into view (`revealRow`) and the match painted there, and the matches in the rendered rows are
 * painted too, with CSS highlights (Ranges, no DOM mutation) as Orca's use-native-chat-find-matches does.
 */
export function useNativeChatFind(
  transcriptRef: React.RefObject<HTMLElement | null>,
  rows: readonly TranscriptRowModel[],
  revealRow: (index: number) => void
): NativeChatFind {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const [reveal, setReveal] = useState(0)
  // The reveal asked for last that has been done: a streamed chunk does not scroll to the match again.
  const revealed = useRef(0)

  // Closed, find depends on nothing, so streamed chunks do not search.
  const searched = open && query ? rows : null
  const matches = useMemo(() => (searched ? findMatches(searched, query) : []), [searched, query])
  const active = matches[activeIndex]

  useLayoutEffect(() => {
    setActiveIndex((current) => (matches.length === 0 ? -1 : current >= 0 && current < matches.length ? current : 0))
  }, [matches])

  // The active match: brought into view when asked to, then painted with the others in rendered rows.
  useEffect(() => {
    const registry = highlights()
    if (!open || !query) {
      registry?.delete(MATCH)
      registry?.delete(ACTIVE)
      return
    }
    const revealing = Boolean(active) && reveal !== revealed.current
    if (active && revealing) {
      revealed.current = reveal
      revealRow(active.row)
    }
    let tries = 0
    let frame = 0
    const paint = () => {
      const root = transcriptRef.current
      if (!root) return
      registry?.set(MATCH, new Highlight(...findRanges(root, query)))
      const element = active ? root.querySelector(`[data-native-chat-row="${active.row}"]`) : null
      if (active && !element && tries++ < PAINT_TRIES) {
        frame = requestAnimationFrame(paint)
        return
      }
      const ranges = element ? findRanges(element, query) : []
      const range = active ? ranges[Math.min(active.nth, ranges.length - 1)] : undefined
      if (range) registry?.set(ACTIVE, new Highlight(range))
      else registry?.delete(ACTIVE)
      // The match itself in the middle of the view, as before (its row may be taller than the view).
      if (range && revealing) range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    }
    paint()
    return () => cancelAnimationFrame(frame)
  }, [open, query, active, reveal, searched, revealRow, transcriptRef])

  useEffect(
    () => () => {
      highlights()?.delete(MATCH)
      highlights()?.delete(ACTIVE)
    },
    []
  )

  const step = useCallback(
    (direction: 1 | -1) => {
      if (matches.length === 0) return
      setReveal((n) => n + 1)
      setActiveIndex((current) => (current + direction + matches.length) % matches.length)
    },
    [matches.length]
  )

  return {
    open,
    query,
    matchCount: matches.length,
    activeIndex,
    activeRow: active?.row ?? -1,
    setQuery: (next) => {
      setReveal((n) => n + 1)
      setQuery(next)
    },
    show: () => setOpen(true),
    close: () => setOpen(false),
    step
  }
}

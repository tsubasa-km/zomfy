import { memo, useEffect, useRef, useState } from 'react'
import { NativeChatTranscriptRow, type TranscriptRowActions } from './NativeChatTranscriptRow'
import type { TranscriptRowModel } from './native-chat-transcript-model'
import { BLOCK_ROWS, firstShownBlock } from './transcript-blocks'

/** How long a transcript's width stays put before its skipped blocks are laid out at it again. */
const RESIZE_SETTLE_MS = 250

type RowsProps = {
  rows: TranscriptRowModel[]
  sessionId: string
  actions: TranscriptRowActions
  /** The row offering Continue or Retry, which gets `recoveryActions`; -1 for none. */
  recoveryRow: number
  recoveryActions: TranscriptRowActions
}

/**
 * The transcript's rows in fixed blocks by index. A long chat has hundreds of rows, and a
 * streamed chunk changes only the last few: one element per block, rather than per row, is made
 * on each chunk, and a block whose rows are all the same objects as before is not rendered.
 *
 * A chat opens at its latest message, so it mounts with its last blocks only; the older ones are
 * added above them one block at a time while the window is idle (docs/specs/fast-switching-and-chat-bottom.md,
 * "Long chats mount from their end"). Mounting a 400-turn chat at once held the window for seconds.
 */
export function NativeChatTranscriptRows(props: RowsProps) {
  const count = props.rows.length
  // Counted from the first rows it has: a chat often mounts before its transcript has loaded.
  const [from, setFrom] = useState<number | null>(() => (count > 0 ? firstShownBlock(count) : null))
  if (from === null && count > 0) setFrom(firstShownBlock(count))
  useEffect(() => {
    if (from === null || from === 0) return
    const more = () => setFrom((start) => Math.max(0, (start ?? 0) - BLOCK_ROWS))
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(more, { timeout: 1000 })
      return () => cancelIdleCallback(id)
    }
    const id = setTimeout(more, 16)
    return () => clearTimeout(id)
  }, [from])
  const blocks: React.ReactNode[] = []
  for (let start = Math.min(from ?? count, firstShownBlock(count)); start < count; start += BLOCK_ROWS) {
    blocks.push(<TranscriptBlock key={start} start={start} {...props} />)
  }
  return blocks
}

type BlockProps = RowsProps & { start: number }

function blockEnd({ rows, start }: BlockProps): number {
  return Math.min(rows.length, start + BLOCK_ROWS)
}

/** The block's row that offers recovery, or -1. */
function recoveryIn(props: BlockProps): number {
  return props.recoveryRow >= props.start && props.recoveryRow < blockEnd(props) ? props.recoveryRow : -1
}

function sameBlock(prev: BlockProps, next: BlockProps): boolean {
  const end = blockEnd(next)
  if (
    prev.start !== next.start ||
    prev.sessionId !== next.sessionId ||
    prev.actions !== next.actions ||
    blockEnd(prev) !== end ||
    recoveryIn(prev) !== recoveryIn(next) ||
    (recoveryIn(next) !== -1 && prev.recoveryActions !== next.recoveryActions)
  ) {
    return false
  }
  for (let i = next.start; i < end; i++) if (prev.rows[i] !== next.rows[i]) return false
  return true
}

const TranscriptBlock = memo(function TranscriptBlock(props: BlockProps) {
  const { rows, start, sessionId, actions, recoveryActions } = props
  const recovery = recoveryIn(props)
  const out: React.ReactNode[] = []
  for (let index = start; index < blockEnd(props); index++) {
    out.push(
      <NativeChatTranscriptRow
        key={index}
        row={rows[index]!}
        rowKey={`${sessionId}:${index}`}
        actions={index === recovery ? recoveryActions : actions}
      />
    )
  }
  return <SkippableBlock>{out}</SkippableBlock>
}, sameBlock)

/**
 * A block the browser may skip laying out and painting while it is off screen
 * (content-visibility), which keeps a long chat's per-chunk layout to the blocks in view. It
 * becomes skippable only after it has been laid out at its width, so the browser holds its real
 * size (contain-intrinsic-size: auto) rather than a guess, and the transcript's height and scroll
 * positions stay exact. Find, selection and the message rail read the DOM, which is all there.
 */
function SkippableBlock({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    let frame = 0
    // The size is recorded after a frame's layout, which runs after its animation callbacks: a
    // callback in the frame after comes once the block has been laid out at its width.
    const skipLater = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          element.style.contentVisibility = 'auto'
        })
      })
    }
    let width: number | null = null
    let settle: ReturnType<typeof setTimeout> | undefined
    // A new width rewraps the text, so a skipped block's kept height would be wrong: it is laid
    // out again (for a frame) before it may be skipped again. While the width keeps changing (a
    // pane's seam being dragged) that waits until it settles: laying out every block of every
    // chat on each step of the drag held the window for seconds.
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0)
      if (next === width) return
      const first = width === null
      width = next
      clearTimeout(settle)
      if (first) return skipLater()
      settle = setTimeout(() => {
        element.style.contentVisibility = 'visible'
        skipLater()
      }, RESIZE_SETTLE_MS)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      clearTimeout(settle)
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <div ref={ref} data-native-chat-block className="flex flex-col gap-5 [contain-intrinsic-size:auto_1500px]">
      {children}
    </div>
  )
}

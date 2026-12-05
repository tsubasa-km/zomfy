import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from 'react'
import { NativeChatTranscriptRow, type TranscriptRowActions } from './NativeChatTranscriptRow'
import type { TranscriptRowModel } from './native-chat-transcript-model'
import { BLOCK_ROWS } from './transcript-blocks'
import { BLOCK_GAP_PX } from './transcript-window'
import { BLOCK_AT, useTranscriptWindow } from './use-transcript-window'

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

type WindowProps = RowsProps & {
  scrollRef: React.RefObject<HTMLDivElement | null>
  columnRef: React.RefObject<HTMLDivElement | null>
  /** Whether the transcript is in front: a kept chat behind another tab keeps the blocks it had. */
  shown: boolean
  /** Find's active match, whose block stays rendered; -1 for none. */
  focusRow: number
}

export type TranscriptRowsHandle = { revealRow: (index: number) => void }

/**
 * The transcript's rows in fixed blocks by index. A long chat has thousands of rows, and a streamed
 * chunk changes only the last few: one element per block, rather than per row, is made on each chunk,
 * and a block whose rows are all the same objects as before is not rendered.
 *
 * Only the blocks within a screen of the view are rendered, with those a selection spans and the one
 * holding find's active match; every run of the others is one empty box of their height, so the
 * scrollbar is as it would be with every row there (docs/specs/light-long-threads.md, option B). A chat
 * opens at its latest message, so it mounts with its last blocks.
 */
export const NativeChatTranscriptRows = forwardRef<TranscriptRowsHandle, WindowProps>(function NativeChatTranscriptRows(props, ref) {
  const { scrollRef, columnRef, shown, focusRow, ...rowsProps } = props
  const count = props.rows.length
  const win = useTranscriptWindow(scrollRef, columnRef, count, focusRow, shown)
  useImperativeHandle(ref, () => ({ revealRow: win.revealRow }), [win.revealRow])
  const out: React.ReactNode[] = []
  let space: number | null = null
  let spaceHeight = 0
  const closeSpace = () => {
    if (space === null) return
    out.push(<BlockSpace key={`space:${space}`} start={space} height={spaceHeight} />)
    space = null
    spaceHeight = 0
  }
  for (let start = 0; start < count; start += BLOCK_ROWS) {
    if (win.rendered.has(start)) {
      closeSpace()
      out.push(<TranscriptBlock key={start} start={start} measure={win.measure} {...rowsProps} />)
    } else {
      if (space === null) space = start
      else spaceHeight += BLOCK_GAP_PX
      spaceHeight += win.heightOf(start)
    }
  }
  closeSpace()
  return out
})

/** Blocks not rendered, standing in at their height so the scroll positions around them hold. */
const BlockSpace = memo(function BlockSpace({ start, height }: { start: number; height: number }) {
  return <div aria-hidden {...{ [BLOCK_AT]: start }} data-native-chat-block-space style={{ height }} />
})

type BlockProps = RowsProps & { start: number; measure: (start: number, height: number) => void }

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
    prev.measure !== next.measure ||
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
  const { rows, start, sessionId, actions, recoveryActions, measure } = props
  const recovery = recoveryIn(props)
  const out: React.ReactNode[] = []
  for (let index = start; index < blockEnd(props); index++) {
    // A box-less wrapper names the row's index, for find and the message rail to reach it.
    out.push(
      <div key={index} data-native-chat-row={index} className="contents">
        <NativeChatTranscriptRow row={rows[index]!} rowKey={`${sessionId}:${index}`} actions={index === recovery ? recoveryActions : actions} />
      </div>
    )
  }
  return (
    <SkippableBlock start={start} measure={measure}>
      {out}
    </SkippableBlock>
  )
}, sameBlock)

/**
 * A block the browser may skip laying out and painting while it is off screen
 * (content-visibility), which keeps a long chat's per-chunk layout to the blocks in view. It
 * becomes skippable only after it has been laid out at its width, so the browser holds its real
 * size (contain-intrinsic-size: auto) rather than a guess, and the transcript's height and scroll
 * positions stay exact.
 */
function SkippableBlock({ start, measure, children }: { start: number; measure: (start: number, height: number) => void; children: React.ReactNode }) {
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
      // Its height, for the empty box that stands in for it once it leaves the view.
      measure(start, entry?.borderBoxSize[0]?.blockSize ?? element.offsetHeight)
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
  }, [start, measure])
  return (
    <div ref={ref} {...{ [BLOCK_AT]: start }} data-native-chat-block className="flex flex-col gap-5 [contain-intrinsic-size:auto_1500px]">
      {children}
    </div>
  )
}

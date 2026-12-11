import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// Ported from Orca's NativeChatMessageRail: a column of ticks down the right edge of the
// transcript, one per user message; each previews its message and jumps to it.

/** One prompt: its user row's key and index among the transcript's rows, and a preview of it. */
export type RailItem = { id: string; row: number; text: string }

const ROOMY_TICKS = 12
/** Past this many the ticks close up further; past what the column holds, it scrolls. */
const CROWDED_TICKS = 40

/** How far a navigation key moves through the messages; null for any other key. */
function railKeyStep(key: string, index: number, count: number): number | null {
  if (key === 'ArrowDown') return Math.min(count - 1, index + 1)
  if (key === 'ArrowUp') return Math.max(0, index - 1)
  if (key === 'Home') return 0
  return key === 'End' ? count - 1 : null
}

/** How long the pointer rests on a tick before its preview shows (the app's tooltip delay). */
const PREVIEW_DELAY_MS = 300

/**
 * The user message the reader is in: the last one whose top has scrolled past the view's top.
 * Runs on every scroll frame, which a streaming chat makes every frame. The rows stand in transcript
 * order, so their tops only grow: a binary search reads a handful of them, not every one, which on a
 * long chat would each force a layout (docs/specs/light-long-threads.md).
 */
function readActiveId(scroller: HTMLElement, rows: readonly HTMLElement[], items: RailItem[]): string | null {
  const top = scroller.getBoundingClientRect().top + 48
  let low = 0
  let high = rows.length - 1
  let last = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (rows[middle]!.getBoundingClientRect().top <= top) {
      last = middle
      low = middle + 1
    } else high = middle - 1
  }
  const ids = new Set(items.map((item) => item.id))
  for (let i = last; i >= 0; i--) {
    const id = rows[i]!.getAttribute('data-native-chat-user-row')
    if (id && ids.has(id)) return id
  }
  // No prompt rendered above the view (only the rows near it are): the last prompt before the first
  // rendered row, from the rows' order.
  const first = Number(scroller.querySelector('[data-native-chat-row]')?.getAttribute('data-native-chat-row') ?? 0)
  return items.findLast((item) => item.row < first)?.id ?? items[0]?.id ?? null
}

/** `onJump` brings a prompt's row into view, rendering it first if it is not (the transcript's revealRow). */
type RailProps = { items: RailItem[]; scrollRef: React.RefObject<HTMLDivElement | null>; onJump: (row: number) => void }

/** A mark (and tooltip) per prompt: rendered again only when the prompts change, not with each streamed chunk. */
export const NativeChatMessageRail = memo(
  MessageRail,
  (prev: RailProps, next: RailProps) =>
    prev.scrollRef === next.scrollRef &&
    prev.onJump === next.onJump &&
    prev.items.length === next.items.length &&
    prev.items.every((item, i) => item.id === next.items[i]!.id && item.text === next.items[i]!.text)
)

function MessageRail({ items, scrollRef, onJump }: RailProps) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [preview, setPreview] = useState<number | null>(null)
  const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const railRef = useRef<HTMLDivElement>(null)
  // Parents rebuild `items` every render; reading it through a ref keeps the listener stable,
  // and the frame throttle keeps a replaying transcript from cascading renders into a loop.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const itemsKey = items.map((item) => item.id).join('\n')

  // A column too long for the transcript's height scrolls, keeping the reader's message in view.
  useEffect(() => {
    const rail = railRef.current
    const index = itemsRef.current.findIndex((item) => item.id === activeId)
    const tick = index >= 0 ? (rail?.children[index] as HTMLElement | undefined) : undefined
    if (!rail || !tick || rail.scrollHeight <= rail.clientHeight) return
    const top = tick.offsetTop - rail.clientHeight / 2 + tick.offsetHeight / 2
    rail.scrollTop = Math.max(0, Math.min(top, rail.scrollHeight - rail.clientHeight))
  }, [activeId, itemsKey])

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let frame = 0
    // The user rows, looked up again only when rows came or went, not on every scroll.
    let rows: HTMLElement[] | null = null
    const update = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        rows ??= [...scroller.querySelectorAll<HTMLElement>('[data-native-chat-user-row]')]
        const next = readActiveId(scroller, rows, itemsRef.current)
        setActiveId((current) => (current === next ? current : next))
      })
    }
    // Rows that came or went (blocks rendered as the view moves) are read again, and the active
    // prompt with them: a scroll may land before the rows it lands on are rendered.
    const changed = new MutationObserver(() => {
      rows = null
      update()
    })
    changed.observe(scroller, { childList: true, subtree: true })
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      changed.disconnect()
      scroller.removeEventListener('scroll', update)
    }
  }, [itemsKey, scrollRef])

  const jump = useCallback((row: number) => onJump(row), [onJump])
  // One preview for the whole rail, on the tick the pointer rests on or the focus is at: a tooltip per
  // tick made a long chat's rail slow to mount. Moving from tick to tick shows the next one at once.
  const shownPreview = useRef<{ index: number | null; hiddenAt: number }>({ index: null, hiddenAt: 0 })
  const hover = useCallback((index: number | null, now = false) => {
    clearTimeout(previewTimer.current)
    const show = (next: number | null) => {
      if (next === null && shownPreview.current.index !== null) shownPreview.current.hiddenAt = performance.now()
      shownPreview.current.index = next
      setPreview(next)
    }
    if (index === null) return show(null)
    const recent = performance.now() - shownPreview.current.hiddenAt < PREVIEW_DELAY_MS
    if (now || shownPreview.current.index !== null || recent) return show(index)
    previewTimer.current = setTimeout(() => show(index), PREVIEW_DELAY_MS)
  }, [])
  useEffect(() => () => clearTimeout(previewTimer.current), [])

  if (items.length < 2) return null

  const tabId = activeId ?? items[0]?.id
  const spacing = items.length > CROWDED_TICKS ? 'py-px' : items.length > ROOMY_TICKS ? 'py-0.5' : 'py-1'

  return (
    // The column sits centred in the transcript's height and never past it.
    <div className="pointer-events-none absolute inset-y-3 right-2.5 z-10 flex w-6 flex-col justify-center">
      <div
        ref={railRef}
        role="toolbar"
        data-native-chat-rail
        aria-label={t('Your messages')}
        aria-orientation="vertical"
        onKeyDown={(event) => {
          const next = railKeyStep(event.key, items.findIndex((item) => item.id === tabId), items.length)
          if (next === null) return
          event.preventDefault()
          const item = items[next]
          if (!item) return
          jump(item.row)
          ;(railRef.current?.children[next] as HTMLElement | undefined)?.focus()
        }}
        onWheel={(event) => {
          // The rail overlays the transcript without being inside it; pass the wheel through.
          if (scrollRef.current && !event.ctrlKey) scrollRef.current.scrollTop += event.deltaY
        }}
        className="pointer-events-auto relative flex max-h-full w-6 scrollbar-none flex-col overflow-y-auto"
      >
        {items.map((item, index) => (
          <RailTick key={item.id} item={item} index={index} active={item.id === activeId} tab={item.id === tabId} spacing={spacing} onJump={jump} onHover={hover} />
        ))}
        {preview !== null && items[preview] ? <RailPreview railRef={railRef} index={preview} text={items[preview]!.text} /> : null}
      </div>
    </div>
  )
}

type TickProps = {
  item: RailItem
  index: number
  active: boolean
  tab: boolean
  spacing: string
  onJump: (row: number) => void
  onHover: (index: number | null, now?: boolean) => void
}

/** One prompt's mark: drawn again only when its own state changes, not for every tick when the reader moves on. */
const RailTick = memo(function RailTick({ item, index, active, tab, spacing, onJump, onHover }: TickProps) {
  return (
    <button
      type="button"
      data-native-chat-rail-tick={index}
      tabIndex={tab ? 0 : -1}
      aria-label={item.text || t('Message')}
      aria-current={active ? 'true' : undefined}
      onClick={() => onJump(item.row)}
      onPointerEnter={() => onHover(index)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(index, true)}
      onBlur={() => onHover(null)}
      // Padding, not a gap, so the pointer never falls between two ticks.
      className={cn(
        'flex w-full shrink-0 cursor-pointer items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none',
        spacing
      )}
    >
      <span
        aria-hidden
        className={cn(
          'h-[3px] rounded-full transition-[width,background-color] duration-150 motion-reduce:transition-none',
          active ? 'w-5 bg-highlight' : 'w-3 bg-muted-foreground/40'
        )}
      />
    </button>
  )
})

/** The preview of the tick at `index`, placed beside it as each tick's own tooltip was. */
function RailPreview({ railRef, index, text }: { railRef: React.RefObject<HTMLDivElement | null>; index: number; text: string }) {
  const tick = railRef.current?.querySelector<HTMLElement>(`[data-native-chat-rail-tick="${index}"]`)
  if (!tick) return null
  return (
    <Tooltip open>
      <TooltipTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-x-0" style={{ top: tick.offsetTop, height: tick.offsetHeight }} />
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={8} className="max-w-72">
        <p className="line-clamp-2 text-xs leading-snug">{text || t('Message')}</p>
      </TooltipContent>
    </Tooltip>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { letsGoOfBottom, stickAfterScroll, type ScrollInput } from './stick-to-bottom'

type FollowOptions = {
  scrollRef: React.RefObject<HTMLDivElement | null>
  columnRef: React.RefObject<HTMLDivElement | null>
  /** Whether the chat is in front: a kept chat behind another tab is not followed. */
  shown: boolean
  sessionId: string
  items: unknown
  turnStartedAt: number | null
  empty: boolean
}

/**
 * A transcript follows its latest output (docs/specs/fast-switching-and-chat-bottom.md). Every time a
 * chat is shown it starts at its latest message (opened, its tab or set brought to the front, restored);
 * no scroll position is kept for it. Then it follows what grows below until the person scrolls up.
 * Returns whether it is at the bottom, the scroller's handlers, and the jump back to the latest.
 */
export function useFollowBottom({ scrollRef, columnRef, shown, sessionId, items, turnStartedAt, empty }: FollowOptions) {
  const stick = useRef(true)
  const lastTop = useRef(0)
  const shownRef = useRef(shown)
  shownRef.current = shown
  const [atBottom, setAtBottom] = useState(true)
  const touchY = useRef<number | null>(null)

  const toLatest = (scroller: HTMLElement) => {
    scroller.scrollTop = scroller.scrollHeight
    lastTop.current = scroller.scrollTop
  }
  // Shown (opened, or brought back to the front while it waited mounted behind another tab), a
  // chat starts at its latest message, before the frame is painted.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!shown) return
    stick.current = true
    setAtBottom(true)
    if (scroller) toLatest(scroller)
  }, [sessionId, shown]) // eslint-disable-line react-hooks/exhaustive-deps
  // Out of sight, it is not followed: being shown takes it to the latest anyway, and measuring a
  // hidden transcript would lay it out for nothing.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (scroller && stick.current && shownRef.current) toLatest(scroller)
  }, [items, turnStartedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  // Rows that grow after they render (code, images, a transcript that has just loaded, the
  // composer growing below) keep a transcript followed to the bottom there.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let height = scroller.clientHeight
    const follow = () => {
      // A transcript that had no height was out of sight: shown again, it starts at its latest message.
      if (height === 0 && scroller.clientHeight > 0) {
        stick.current = true
        setAtBottom(true)
      }
      height = scroller.clientHeight
      if (stick.current && shownRef.current) toLatest(scroller)
    }
    const observer = new ResizeObserver(follow)
    observer.observe(scroller)
    if (columnRef.current) observer.observe(columnRef.current)
    return () => observer.disconnect()
  }, [empty]) // eslint-disable-line react-hooks/exhaustive-deps

  const letGoOn = (input: ScrollInput) => {
    if (!stick.current || !letsGoOfBottom(input)) return
    stick.current = false
    setAtBottom(false)
  }
  const jumpToLatest = () => {
    const scroller = scrollRef.current
    if (!scroller) return
    stick.current = true
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
  }

  const handlers = {
    onScroll: (event: React.UIEvent<HTMLDivElement>) => {
      const el = event.currentTarget
      if (!shownRef.current) return
      stick.current = stickAfterScroll(stick.current, lastTop.current, el)
      lastTop.current = el.scrollTop
      setAtBottom(stick.current)
    },
    // The person moving up lets go at once, before the scroll lands, so output streaming in
    // meanwhile does not pull them back down.
    onWheel: (event: React.WheelEvent<HTMLDivElement>) => letGoOn({ kind: 'wheel', deltaY: event.deltaY }),
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => letGoOn({ kind: 'key', key: event.key, shiftKey: event.shiftKey }),
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      const el = event.currentTarget
      if (event.target !== el) return
      // Only the scrollbar's gutter: the right one of the two stable gutters.
      const gutter = (el.offsetWidth - el.clientWidth) / 2
      if (gutter > 0 && event.clientX >= el.getBoundingClientRect().right - gutter) letGoOn({ kind: 'scrollbar' })
    },
    onTouchStart: (event: React.TouchEvent<HTMLDivElement>) => (touchY.current = event.touches[0]?.clientY ?? null),
    onTouchMove: (event: React.TouchEvent<HTMLDivElement>) => {
      const y = event.touches[0]?.clientY
      if (y === undefined || touchY.current === null) return
      letGoOn({ kind: 'touch', dy: y - touchY.current })
      touchY.current = y
    }
  }

  return { atBottom, handlers, jumpToLatest }
}

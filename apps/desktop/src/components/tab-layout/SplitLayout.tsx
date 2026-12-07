import { layoutKeyOf } from "@/lib/layout-key";
import { useCallback, useEffect, useRef, useState } from 'react'
import { equalizeRow, setSplitRatio } from '@/features/layout'
import { type LayoutNode } from '@/features/layout'
import { hintRects, useDropHint } from './drop-hint'
import { ratioAt, rectStyle, splitRects, toPx, withRatio, type SeamSlot } from './split-rects'

// Orca's TabGroupSplitNodeTree, drawn flat: every pane is a sibling in one container, placed where
// the split tree says (split-rects.ts), in a fixed order (by group id). A split or a closed pane
// changes only where the panes sit; no pane moves in the DOM or mounts again, so the chats it keeps
// (keep-mounted-tabs.ts) stay as they are, scroll positions included.

function Seam({
  seam,
  onDrag,
  onDone,
  onEqualize
}: {
  seam: SeamSlot
  onEqualize: (seam: SeamSlot) => void
  onDrag: (seam: SeamSlot, event: PointerEvent, area: DOMRect) => void
  onDone: (seam: SeamSlot) => void
}) {
  const isHorizontal = seam.direction === 'horizontal'
  const [dragging, setDragging] = useState(false)
  const cleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => () => cleanupRef.current?.(), [])

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (cleanupRef.current) return
    const handle = event.currentTarget
    const container = handle.parentElement
    if (!container) return
    setDragging(true)
    handle.setPointerCapture(event.pointerId)
    // Read once: the container does not move while the seam is dragged.
    const area = container.getBoundingClientRect()
    const onMove = (move: PointerEvent) => {
      if (move.pointerId === event.pointerId) onDrag(seam, move, area)
    }
    const cleanup = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', cleanup)
      handle.removeEventListener('pointercancel', cleanup)
      handle.removeEventListener('lostpointercapture', cleanup)
      cleanupRef.current = null
      setDragging(false)
      onDone(seam)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', cleanup)
    handle.addEventListener('pointercancel', cleanup)
    handle.addEventListener('lostpointercapture', cleanup)
    cleanupRef.current = cleanup
  }

  return (
    <div
      data-split-handle={seam.direction}
      data-split-path={seam.path}
      className={`tab-group-split-resize-handle absolute z-10 ${isHorizontal ? 'is-vertical' : 'is-horizontal'}${dragging ? ' is-dragging' : ''}`}
      style={rectStyle(seam.rect)}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onEqualize(seam)}
    />
  )
}

export function SplitLayout({
  layoutKey,
  node,
  renderLeaf
}: {
  layoutKey: string
  node: LayoutNode
  renderLeaf: (groupId: string) => React.ReactNode
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  // The tree as dragged so far: style writes during the drag, the store hears only the final ratio (Orca STA-3328).
  const dragged = useRef<{ root: LayoutNode; path: string; ratio: number } | null>(null)
  const { panes, seams } = splitRects(node)
  const order = [...panes].sort((a, b) => (a.groupId < b.groupId ? -1 : a.groupId > b.groupId ? 1 : 0))

  const place = useCallback((root: LayoutNode) => {
    const container = containerRef.current
    if (!container) return
    const next = splitRects(root)
    const panes = new Map(next.panes.map((pane) => [pane.groupId, pane.rect]))
    const seams = new Map(next.seams.map((seam) => [seam.path, seam.rect]))
    // The container's own children only: a selector query would walk every node of every pane.
    for (const el of container.children) {
      if (!(el instanceof HTMLElement)) continue
      const rect = el.dataset.paneSlot !== undefined ? panes.get(el.dataset.paneSlot) : el.dataset.splitPath !== undefined ? seams.get(el.dataset.splitPath) : undefined
      if (rect) Object.assign(el.style, rectStyle(rect))
    }
  }, [])

  const onDrag = useCallback(
    (seam: SeamSlot, event: PointerEvent, area: DOMRect) => {
      const across = seam.direction === 'horizontal'
      const size = across ? area.width : area.height
      const start = toPx(across ? seam.area.left : seam.area.top, size) + (across ? area.left : area.top)
      const span = toPx(across ? seam.area.width : seam.area.height, size)
      const ratio = ratioAt(across ? event.clientX : event.clientY, start, span, seam)
      const root = withRatio(dragged.current?.root ?? node, seam.path, ratio)
      dragged.current = { root, path: seam.path, ratio }
      place(root)
    },
    [node, place]
  )
  const onDone = useCallback(
    (seam: SeamSlot) => {
      const done = dragged.current
      dragged.current = null
      if (done && done.path === seam.path) setSplitRatio(layoutKeyOf(layoutKey), seam.path, done.ratio)
    },
    [layoutKey]
  )

  const onEqualize = useCallback((seam: SeamSlot) => equalizeRow(layoutKeyOf(layoutKey), seam.path), [layoutKey])
  const hint = useDropHint(layoutKeyOf(layoutKey))

  return (
    <div ref={containerRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {order.map((pane) => (
        <div key={pane.groupId} data-pane-slot={pane.groupId} className="absolute flex min-h-0 min-w-0 overflow-hidden" style={rectStyle(pane.rect)}>
          {renderLeaf(pane.groupId)}
        </div>
      ))}
      {seams.map((seam) => (
        <Seam key={`seam:${seam.path}`} seam={seam} onDrag={onDrag} onDone={onDone} onEqualize={onEqualize} />
      ))}
      {hint &&
        hintRects(node, hint).map((share) => (
          <div
            key={`hint:${share.id}`}
            aria-hidden
            data-tab-drop-zone={share.taken ? (hint.target.kind === 'split' ? hint.target.side : 'center') : 'share'}
            className={share.taken ? 'tab-drop-overlay' : 'tab-drop-overlay tab-drop-overlay--share'}
            style={share.style}
          />
        ))}
    </div>
  )
}

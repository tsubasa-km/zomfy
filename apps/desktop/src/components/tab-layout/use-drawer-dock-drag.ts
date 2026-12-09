import { useEffect, useRef, useState } from 'react'
import { setDrawerDock } from '@/stores/drawer-dock-store'
import { drawerAlongEdge, drawerDragTarget, type DrawerDock, type DrawerEdge, type DrawerPoint } from './drawer-docking'

interface DockDrag {
  handle: HTMLButtonElement
  pointerId: number
  start: DrawerPoint
  edge: DrawerEdge
  offset: number
  detached: boolean
  moved: boolean
}

export interface DockPreview {
  dock: DrawerDock | null
  x: number
  y: number
}

/**
 * Either handle dragged slides the drawer along its edge or docks it on another (docs/specs/drawer-edge-docking.md):
 * the pointer events for both handles, the preview while dragging, and whether the drag swallows the click that
 * ends it. `onStart` runs as a press begins one; Escape, or losing the pointer, leaves the drawer where it was.
 */
export function useDrawerDockDrag(rootRef: React.RefObject<HTMLDivElement | null>, edge: DrawerEdge, blocked: () => boolean, onStart: () => void) {
  const drag = useRef<DockDrag | null>(null)
  const ignorePointerClick = useRef(false)
  const [preview, setPreview] = useState<DockPreview | null>(null)

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || blocked() || drag.current) return
    const handle = event.currentTarget
    const rect = handle.getBoundingClientRect()
    const center = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }
    const start = { clientX: event.clientX, clientY: event.clientY }
    ignorePointerClick.current = false
    onStart()
    handle.setPointerCapture(event.pointerId)
    drag.current = {
      handle,
      pointerId: event.pointerId,
      start,
      edge,
      offset: drawerAlongEdge(edge, start) - drawerAlongEdge(edge, center),
      detached: false,
      moved: false
    }
  }

  const updateDrag = (event: React.PointerEvent<HTMLButtonElement>): DockPreview | null => {
    const active = drag.current
    const bounds = rootRef.current?.getBoundingClientRect()
    if (!active || active.pointerId !== event.pointerId || !bounds) return null
    const { clientX, clientY } = event
    if (!active.moved && Math.hypot(clientX - active.start.clientX, clientY - active.start.clientY) < 5) return null
    active.moved = true
    const target = drawerDragTarget(bounds, active.edge, active.start, event, active.offset, active.detached)
    active.detached = target.detached
    return { dock: target.dock, x: clientX - bounds.left, y: clientY - bounds.top }
  }

  const finishDrag = (target: DrawerDock | null = null) => {
    const active = drag.current
    if (!active) return
    drag.current = null
    ignorePointerClick.current = active.moved
    if (active.handle.hasPointerCapture(active.pointerId)) active.handle.releasePointerCapture(active.pointerId)
    setPreview(null)
    if (target) setDrawerDock(target)
  }

  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag.current) return
      event.preventDefault()
      event.stopPropagation()
      finishDrag()
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [])

  const dragEvents = {
    onPointerDown: startDrag,
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      const next = updateDrag(event)
      if (next) setPreview(next)
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => {
      const active = drag.current
      if (!active || active.pointerId !== event.pointerId) return
      const next = updateDrag(event)
      finishDrag(next?.dock)
    },
    onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.pointerId === event.pointerId) finishDrag()
    },
    onLostPointerCapture: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.pointerId === event.pointerId) finishDrag()
    }
  }

  return { drag, ignorePointerClick, preview, dragEvents }
}

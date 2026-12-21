import { useLayoutEffect, useRef, useState } from 'react'

// A submenu of the "+" quick pick's cascading menus (NewTabMenu.tsx, docs/specs/panes-as-workspaces.md):
// where it sits beside its branch row, moved out of NewTabMenu.tsx unchanged.

/** Wide enough for the longest names; a submenu flips left when this does not fit on the right. */
const SUBMENU_WIDTH = 248

/**
 * A submenu beside its branch row (docs/specs/panes-as-workspaces.md): to the right, or to the left
 * near the screen's edge, kept inside the window vertically. Positioned within the quick pick.
 */
export function Submenu({
  anchor,
  root,
  level,
  children,
  onEnter
}: {
  anchor: HTMLElement | null
  root: HTMLElement | null
  level: number
  children: React.ReactNode
  onEnter: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!anchor || !root) return
    const a = anchor.getBoundingClientRect()
    const r = root.getBoundingClientRect()
    const height = ref.current?.offsetHeight ?? 0
    // Once a submenu opened to the left, the ones under it keep going left while they fit.
    const fitsRight = a.right + 4 + SUBMENU_WIDTH <= window.innerWidth - 8
    const fitsLeft = a.left - 4 - SUBMENU_WIDTH >= 8
    const goingLeft = a.right <= r.left + 2
    const leftSide = goingLeft ? fitsLeft || !fitsRight : !fitsRight
    const left = (leftSide ? a.left - 4 - SUBMENU_WIDTH : a.right + 4) - r.left
    const top = Math.max(8, Math.min(a.top - 5, window.innerHeight - 8 - height)) - r.top
    setPlace((p) => (p && p.left === left && p.top === top ? p : { left, top }))
  })
  return (
    <div
      ref={ref}
      role="menu"
      data-new-tab-submenu={level}
      className="absolute z-50 max-h-[60vh] overflow-y-auto rounded-[11px] border border-border/80 bg-popover p-1 text-popover-foreground shadow-[0_16px_36px_rgba(0,0,0,0.24)]"
      style={{ width: SUBMENU_WIDTH, left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
      onMouseEnter={onEnter}
    >
      {children}
    </div>
  )
}

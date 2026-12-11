import { isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getThread } from '@/features/threads'
import { createPointerDragChannel } from '@/lib/pointer-drag'
import { THIS_WINDOW } from '@/lib/layout-key'
import { PANE_DROP_EVENT, type WindowDrop } from '@/lib/pane-window'
import { insertPane, layoutFor, setTabMeta, showChat, splitWithTab, takeTabFrom } from '@/features/layout'
import { resolveTabDropTarget } from './tab-drag'
import { splitAndFocus } from './tab-group-commands'

// A tab or a pane's header released over this window from another one (docs/specs/open-in-new-window.md,
// "Moving between windows"; lib/pane-window sends it): it lands as it would from this window's own strip,
// into the pane under the pointer or a new split at its edge, and leaves the window it came from.

/** A pane's header being dragged: it has no drop target in its own window, only outside it. */
export const paneHeaderDrag = createPointerDragChannel<{ groupId: string }>()

/** Places what another window dropped here, at the point it was released; the pane it lands in takes the focus. */
export function acceptWindowDrop(drop: WindowDrop): void {
  splitAndFocus(THIS_WINDOW, () => placeWindowDrop(drop))
}

function placeWindowDrop(drop: WindowDrop): void {
  const point = { x: drop.at.x / window.devicePixelRatio, y: drop.at.y / window.devicePixelRatio }
  const pane = document.elementFromPoint(point.x, point.y)?.closest<HTMLElement>('[data-tab-group-id]') ?? null
  const groupId = pane?.dataset.tabGroupId ?? layoutFor(THIS_WINDOW).focusedGroupId
  // As a drag from no tab here: the strip inserts, every edge splits, the body adds to the pane.
  const target = pane ? resolveTabDropTarget({ layoutKey: THIS_WINDOW, tabId: '', groupId: '', kind: 'editor' }, groupId, pane, point) : null
  if (drop.kind === 'pane') {
    insertPane(THIS_WINDOW, groupId, target?.kind === 'split' ? target.side : 'right', target?.kind === 'split' ? target.mode : 'auto', drop.pane, drop.from)
    return
  }
  // A tab from another window's drawer joins this window's strip.
  setTabMeta(drop.tabId, { drawer: false })
  if (getThread(drop.tabId)) showChat(drop.tabId)
  if (target?.kind === 'insert') return takeTabFrom(drop.from, THIS_WINDOW, drop.tabId, target.groupId, target.index)
  takeTabFrom(drop.from, THIS_WINDOW, drop.tabId, groupId, Number.MAX_SAFE_INTEGER)
  if (target?.kind === 'split') splitWithTab(THIS_WINDOW, drop.tabId, groupId, target.side, target.mode)
}

/** A tab or a pane's header released over this window from another one lands here; returns the stop. */
export function listenForWindowDrops(): () => void {
  if (!isTauri()) return () => {}
  const stop = listen<WindowDrop>(PANE_DROP_EVENT, (event) => acceptWindowDrop(event.payload))
  return () => void stop.then((unlisten) => unlisten())
}

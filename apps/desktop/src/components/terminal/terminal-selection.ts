import type { FitAddon } from '@xterm/addon-fit'
import type { IDisposable, Terminal } from '@xterm/xterm'

// What xterm.js leaves to its host about selecting text: telling a click on a link from a drag over
// it, and keeping a selection that a resize or a program using the mouse would clear or move.
// Checked on screen by scripts/check-terminal-selection.ts.

/** How far, in CSS pixels, the pointer may move between press and release and still be a click. */
const CLICK_SLOP = 4

/**
 * Tells whether a release over a link is a click on it. xterm activates a link whenever the button
 * goes down and up over the same one, so selecting part of a path opened it, and a double click
 * opened it twice.
 */
export function trackLinkClicks(element: HTMLElement): (release: MouseEvent) => boolean {
  let press: { x: number; y: number } | null = null
  element.addEventListener('mousedown', (e) => (press = { x: e.clientX, y: e.clientY }), true)
  return (release) =>
    press !== null && release.detail <= 1 && Math.hypot(release.clientX - press.x, release.clientY - press.y) <= CLICK_SLOP
}

/** Copies the selection; with none it leaves the clipboard as it is. */
export function copySelection(xterm: Pick<Terminal, 'hasSelection' | 'getSelection'>, write: (text: string) => void): void {
  if (xterm.hasSelection()) write(xterm.getSelection())
}

/**
 * Fits the terminal to its pane, keeping the selection on its text or dropping it. xterm clears the
 * selection when the number of rows changes (xtermjs/xterm.js#5300), and when the columns change it
 * keeps the old coordinates while the lines rewrap, which puts the highlight on other text.
 */
export function fitKeepingSelection(
  xterm: Pick<Terminal, 'cols' | 'buffer' | 'getSelection' | 'getSelectionPosition' | 'select' | 'clearSelection' | 'registerMarker'>,
  fit: Pick<FitAddon, 'fit'>
): void {
  const at = xterm.getSelectionPosition()
  if (!at) return fit.fit()
  const text = xterm.getSelection()
  const { baseY, cursorY } = xterm.buffer.active
  // A marker goes with its line when the lines above it rewrap.
  const marker = xterm.registerMarker(at.start.y - baseY - cursorY)
  fit.fit()
  const row = marker.line
  marker.dispose()
  if (row === at.start.y && xterm.getSelection() === text) return
  if (row >= 0) xterm.select(at.start.x, row, (at.end.y - at.start.y) * xterm.cols + at.end.x - at.start.x)
  if (row < 0 || xterm.getSelection() !== text) xterm.clearSelection()
}

/** The private modes that turn mouse reports on, as xterm names them in `modes.mouseTrackingMode`. */
const MOUSE_MODES = new Map<number, Terminal['modes']['mouseTrackingMode']>([
  [9, 'x10'],
  [1000, 'vt200'],
  [1002, 'drag'],
  [1003, 'any']
])

/**
 * Keeps a Shift+drag selection in a program that takes the mouse (Claude Code, vim, tmux). xterm
 * counts every mouse report as typing, which clears the selection, so while there is one:
 * - moving the pointer is not reported (a program in any-motion mode would clear it at once);
 * - a right press is not reported, as it is there to open the menu or copy;
 * - a mouse mode sent again waits: xterm clears the selection, or stops the drag, even when the
 *   mode is the one already on, as it is when a program redraws itself.
 */
export function keepSelectionFromMousePrograms(
  xterm: Pick<Terminal, 'hasSelection' | 'onSelectionChange' | 'modes' | 'parser' | 'write'>,
  element: HTMLElement
): IDisposable {
  const view = element.ownerDocument.defaultView
  let dragging = false
  let waiting: number | null = null
  const tracking = () => xterm.modes.mouseTrackingMode

  const applyWaiting = () => {
    if (waiting === null || dragging || xterm.hasSelection()) return
    const mode = waiting
    waiting = null
    if (tracking() !== 'none' && tracking() !== MOUSE_MODES.get(mode)) xterm.write(`\x1b[?${mode}h`)
  }
  const endDrag = () => {
    dragging = false
    applyWaiting()
  }

  element.addEventListener(
    'mousemove',
    (e) => {
      if (e.buttons === 0 && tracking() === 'any' && xterm.hasSelection()) e.stopPropagation()
    },
    true
  )
  element.addEventListener(
    'mousedown',
    (e) => {
      if (tracking() === 'none') return
      if (e.button === 0 && e.shiftKey) {
        dragging = true
        // After xterm's own release handler on the document, which ends the selection.
        view?.addEventListener('mouseup', endDrag, { once: true })
      } else if (e.button === 2 && xterm.hasSelection()) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    true
  )

  const handlers = [
    xterm.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
      if (!params.every((p) => typeof p === 'number' && MOUSE_MODES.has(p))) return false
      if (tracking() === 'none' || !(dragging || xterm.hasSelection())) {
        waiting = null
        return false
      }
      waiting = params.at(-1) as number
      return true
    }),
    xterm.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
      if (params.some((p) => typeof p === 'number' && MOUSE_MODES.has(p))) waiting = null
      return false
    }),
    xterm.onSelectionChange(applyWaiting)
  ]
  return {
    dispose: () => {
      view?.removeEventListener('mouseup', endDrag)
      for (const handler of handlers) handler.dispose()
    }
  }
}

import type { IDisposable } from '@xterm/xterm'
import { IS_MAC } from '@/keybindings/keybinding-chords'

// Opening what a terminal prints (docs/specs/terminal-links.md): a click opens a link, while a double
// click and a drag are about the text.

/** How far, in CSS pixels, the pointer may move between press and release and still be a click. */
const CLICK_SLOP = 4

/** How long after its release a plain click waits for the second press of a double click. */
export const DOUBLE_CLICK_MS = 300

/** What a link leads to: Shift opens a web link only, on a path it is about the text. */
export type LinkKind = 'web' | 'file'

type Keys = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

/** The held key that counts for links: Ctrl (⌘ on macOS) before Shift. */
export function linkKeyOf(keys: Keys): 'mod' | 'shift' | 'none' {
  if (IS_MAC ? keys.metaKey : keys.ctrlKey) return 'mod'
  return keys.shiftKey ? 'shift' : 'none'
}

/** Opens a link its release was a click on; does nothing after a drag or a double click. */
export type OpenLink = (release: MouseEvent, kind: LinkKind, open: () => void) => void

/**
 * Tells clicks on a link from selecting its text. xterm activates a link whenever a button goes down
 * and up over the same one, whichever the button and keys and however far the pointer went in between.
 */
export function trackLinkClicks(
  element: HTMLElement,
  terminal: { hasSelection: () => boolean; /** Whether a program in it takes the mouse. */ mouseTaken: () => boolean }
): OpenLink {
  let press: { x: number; y: number; extends: boolean } | null = null
  let waiting: ReturnType<typeof setTimeout> | undefined
  element.addEventListener(
    'mousedown',
    (e) => {
      // The second press of a double click, or the start of a drag: the click before was not for the link.
      clearTimeout(waiting)
      // Shift+click with a selection moves the selection's end, wherever it lands.
      press = { x: e.clientX, y: e.clientY, extends: linkKeyOf(e) === 'shift' && terminal.hasSelection() }
    },
    true
  )
  return (release, kind, open) => {
    if (press === null || release.button !== 0 || release.detail > 1) return
    if (Math.hypot(release.clientX - press.x, release.clientY - press.y) > CLICK_SLOP) return
    const key = linkKeyOf(release)
    if (key === 'none') {
      if (!terminal.mouseTaken()) waiting = setTimeout(open, DOUBLE_CLICK_MS)
    } else if (key === 'mod' || (kind === 'web' && !press.extends)) open()
  }
}

/**
 * Keeps the held key on the element as `data-link-key`, for the cursor (terminal-links.css): a link
 * shows the hand only where a click would open it.
 */
export function trackLinkKey(element: HTMLElement): IDisposable {
  const view = element.ownerDocument.defaultView
  const onKeys = (e: Keys) => void (element.dataset.linkKey = linkKeyOf(e))
  const clear = () => void (element.dataset.linkKey = 'none')
  clear()
  // The pointer brings the keys along when they were pressed while another window had them.
  element.addEventListener('mousemove', onKeys, true)
  view?.addEventListener('keydown', onKeys, true)
  view?.addEventListener('keyup', onKeys, true)
  view?.addEventListener('blur', clear)
  return {
    dispose: () => {
      element.removeEventListener('mousemove', onKeys, true)
      view?.removeEventListener('keydown', onKeys, true)
      view?.removeEventListener('keyup', onKeys, true)
      view?.removeEventListener('blur', clear)
    }
  }
}

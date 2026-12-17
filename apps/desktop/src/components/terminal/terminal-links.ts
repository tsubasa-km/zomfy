import type { IDisposable } from '@xterm/xterm'
import { IS_MAC } from '@/keybindings/keybinding-chords'

// Opening what a terminal prints (docs/specs/terminal-links.md): a link opens only with a key held,
// so a plain click, a double click and a drag are always about the text.

/** How far, in CSS pixels, the pointer may move between press and release and still be a click. */
const CLICK_SLOP = 4

/** What a link leads to: a path opens with Ctrl (⌘) only, a web link with Shift too. */
export type LinkKind = 'web' | 'file'

type Keys = Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>

/** The held key that counts for links: Ctrl (⌘ on macOS) before Shift. */
export function linkKeyOf(keys: Keys): 'mod' | 'shift' | 'none' {
  if (IS_MAC ? keys.metaKey : keys.ctrlKey) return 'mod'
  return keys.shiftKey ? 'shift' : 'none'
}

/**
 * Tells whether a release over a link opens it. xterm activates a link whenever the button goes down
 * and up over the same one, whatever the keys and however far the pointer went in between.
 */
export function trackLinkClicks(element: HTMLElement, hasSelection: () => boolean): (release: MouseEvent, kind: LinkKind) => boolean {
  let press: { x: number; y: number; extends: boolean } | null = null
  element.addEventListener(
    'mousedown',
    // Shift+click with a selection moves the selection's end, wherever it lands.
    (e) => (press = { x: e.clientX, y: e.clientY, extends: linkKeyOf(e) === 'shift' && hasSelection() }),
    true
  )
  return (release, kind) => {
    if (press === null || release.detail > 1 || Math.hypot(release.clientX - press.x, release.clientY - press.y) > CLICK_SLOP) return false
    const key = linkKeyOf(release)
    return key === 'mod' || (key === 'shift' && kind === 'web' && !press.extends)
  }
}

/**
 * Keeps the held key on the element as `data-link-key`, for the cursor (terminal-links.css): a link
 * shows the hand only while a click would open it.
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

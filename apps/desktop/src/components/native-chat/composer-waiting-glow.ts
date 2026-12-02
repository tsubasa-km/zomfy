import { useSetting, type ChatWaitingGlow } from '@/stores/settings-store'

// docs/specs/composer-waiting-glow.md: which pattern a composer's border shows. The patterns
// themselves are composer-waiting-glow.css; Settings previews them with WaitingGlowPreview.

const PATTERNS: readonly ChatWaitingGlow[] = ['rainbow', 'pulse', 'outline']

/**
 * The value of the box's `data-waiting-glow`: absent when the chat does not wait or the glow is
 * off, so an idle composer carries no animation. A saved value Zomfy does not know shows nothing.
 */
export function waitingGlowAttribute(waiting: boolean, pattern: ChatWaitingGlow): Exclude<ChatWaitingGlow, 'off'> | undefined {
  if (!waiting || pattern === 'off' || !PATTERNS.includes(pattern)) return undefined
  return pattern
}

/** The `data-waiting-glow` value for an element that glows when `on`, in the pattern Settings picks. */
export function useWaitingGlow(on: boolean): Exclude<ChatWaitingGlow, 'off'> | undefined {
  return waitingGlowAttribute(on, useSetting('chatWaitingGlow'))
}

// A window out of sight runs no glow: the root says so and the stylesheet pauses every ring.
if (typeof document !== 'undefined') {
  const follow = () => document.documentElement.toggleAttribute('data-window-hidden', document.visibilityState === 'hidden')
  document.addEventListener('visibilitychange', follow)
  follow()
}

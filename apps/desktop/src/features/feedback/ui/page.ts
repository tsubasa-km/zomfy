import { domToPng } from 'modern-screenshot'
import { getElementSelector, isElementGrabbable } from 'react-grab/primitives'
import type { FeedbackContext } from '@zomfy/protocol'
import { WINDOW_ROLE } from '@/lib/window-role'
import { withPointerEvents } from '../model/views'
import { DEV_BUILD } from '../model/pins'

// The page under the overlay: what is at a point, scrolling it, its screenshot and its state.

/**
 * The topmost element of the app at a point, the overlay's own nodes skipped. An open Radix modal
 * sets `pointer-events: none` on the body, which hides everything but the modal's layer from
 * `elementsFromPoint`; it is lifted for the moment of the hit test, so the test sees what is on screen.
 */
export function elementAt(x: number, y: number, host: HTMLElement): Element | null {
  return withPointerEvents(() => {
    const body = document.body
    const candidates = document.elementsFromPoint(x, y).filter((element) => !host.contains(element) && element !== document.documentElement && element !== body)
    return candidates.find((element) => isElementGrabbable(element)) ?? candidates[0] ?? null
  })
}

/** The viewport as a PNG, the overlay's chrome (toolbar, frame, comment box, hover) left out. */
export function captureViewport(): Promise<string> {
  return domToPng(document.documentElement, {
    width: innerWidth,
    height: innerHeight,
    scale: Math.min(devicePixelRatio, 2),
    backgroundColor: getComputedStyle(document.body).backgroundColor,
    filter: (node) => !(node instanceof Element && node.hasAttribute('data-feedback-chrome')),
  })
}

export function scrollUnder(x: number, y: number, dx: number, dy: number, host: HTMLElement): void {
  let element: Element | null = elementAt(x, y, host)
  while (element) {
    const style = getComputedStyle(element)
    const canY = dy !== 0 && element.scrollHeight > element.clientHeight && /(auto|scroll)/.test(style.overflowY)
    const canX = dx !== 0 && element.scrollWidth > element.clientWidth && /(auto|scroll)/.test(style.overflowX)
    if (canX || canY) {
      element.scrollBy(dx, dy)
      return
    }
    element = element.parentElement
  }
}

export function pageContext(host: HTMLElement): FeedbackContext {
  const outside = (element: Element) => !host.contains(element)
  const focused = document.activeElement
  return {
    at: new Date().toISOString(),
    url: location.href,
    title: document.title,
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    windowRole: WINDOW_ROLE,
    selectedTabs: [...document.querySelectorAll('[role="tab"][aria-selected="true"]')]
      .filter(outside)
      .map((tab) => (tab.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    focused: focused && focused !== document.body && outside(focused) ? getElementSelector(focused) : null,
    build: DEV_BUILD ? 'dev' : 'production',
  }
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {}
  const area = document.createElement('textarea')
  area.value = text
  area.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}

export const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()))

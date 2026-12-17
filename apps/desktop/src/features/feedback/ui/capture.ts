import { invoke, isTauri } from '@tauri-apps/api/core'
import { CHROME_CLEAR_MS, DOM_LIMIT_MS, NATIVE_LIMIT_MS, withinTime } from '../model/capture-limits'
import { blobToDataUrl } from '../model/crop'
import type { FeedbackShot } from '../model/feedback-store'
import { drawPage } from './page-picture'

// The viewport's picture (docs/specs/dev-feedback-overlay.md, "How a shot is taken"): the marks are in
// it, the overlay's chrome (toolbar, frame, comment box, hover) is not.

/** The next frame; soon after, when none comes (a hidden or minimized window draws none). */
const nextFrame = () =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, 100)
    requestAnimationFrame(() => {
      clearTimeout(timer)
      done()
    })
  })

/** Once what was just set is on screen. */
async function painted(): Promise<void> {
  await nextFrame()
  await nextFrame()
}

/** Only the Windows app's web view takes its own picture (src-tauri/src/webview_capture.rs). */
const isNative = () => isTauri() && navigator.userAgent.includes('Windows')

/**
 * The screen as it is now, with what was just set on it. Never throws, and never takes longer than its
 * limit: null then, and the marks go without a shot.
 */
export async function captureViewport(host: HTMLElement): Promise<FeedbackShot | null> {
  const width = innerWidth
  const native = isNative()
  const limit = native ? NATIVE_LIMIT_MS : DOM_LIMIT_MS
  const stop = new AbortController()
  const picture = (native ? captureWebView(host) : painted().then(() => drawPage(stop.signal))).catch((error: unknown) => {
    console.warn('[feedback] no shot:', error)
    return null
  })
  const png = await withinTime(picture, limit)
  if (!png) console.warn(`[feedback] no shot within ${limit} ms`)
  stop.abort(new Error('late'))
  return png ? { png, width } : null
}

/**
 * The chrome is made transparent for the web view's frame (feedback.css), not hidden, so a comment box
 * goes on taking what is typed.
 */
async function captureWebView(host: HTMLElement): Promise<string> {
  host.setAttribute('data-capturing', '')
  const showChrome = () => host.removeAttribute('data-capturing')
  let clear: ReturnType<typeof setTimeout> | undefined
  try {
    await painted()
    clear = setTimeout(showChrome, CHROME_CLEAR_MS)
    const png = await invoke<ArrayBuffer>('capture_webview')
    return await blobToDataUrl(new Blob([png], { type: 'image/png' }))
  } finally {
    clearTimeout(clear)
    showChrome()
  }
}

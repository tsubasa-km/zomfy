import { isTauri } from '@tauri-apps/api/core'
import { PhysicalPosition, PhysicalSize } from '@tauri-apps/api/dpi'
import type { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { LOCAL_HOST } from '@/daemon/hosts'
import { openAppWindow } from '@/features/layout'
import { getThreads, subscribeThreads } from '@/features/threads'
import { operatingThreads } from './selectors'

// The glowing frame around the window an agent operates (docs/specs/computer-use.md, "What the person
// sees"): a transparent, click-through, always-on-top window of its own, around the target's bounds on
// this computer. Pulsing while a call runs, amber while a card waits; it stays a moment after a call,
// so a run of calls reads as one. Only the main window keeps it, and only in the Tauri app.

const LABEL = 'computer-frame'
/** How far outside the window the frame is drawn, in physical pixels. */
const MARGIN = 6
const LINGER_MS = 1500

type Tone = 'acting' | 'asking'
interface Wanted {
  tone: Tone
  bounds: { x: number; y: number; width: number; height: number }
}

/** What the frame should show now: the asking chat first, then the acting one; null for none. */
export function wantedFrame(threads = getThreads()): Wanted | null {
  const local = operatingThreads(threads).filter((t) => t.hostId === LOCAL_HOST && t.target && !t.target.minimized)
  const chosen = local.find((t) => t.activity === 'asking') ?? local[0]
  return chosen?.target ? { tone: chosen.activity, bounds: chosen.target.bounds } : null
}

export function frameUrl(tone: Tone): string {
  return `computer-frame.html?tone=${tone}`
}

export function startComputerUseFrame(): () => void {
  if (!isTauri()) return () => undefined
  let shown: { window: WebviewWindow; tone: Tone; key: string } | null = null
  let linger: ReturnType<typeof setTimeout> | null = null
  let last: Wanted | null = null

  const close = () => {
    void shown?.window.close().catch(() => undefined)
    shown = null
  }
  const place = async (window: WebviewWindow, bounds: Wanted['bounds']) => {
    await window.setPosition(new PhysicalPosition(bounds.x - MARGIN, bounds.y - MARGIN))
    await window.setSize(new PhysicalSize(bounds.width + 2 * MARGIN, bounds.height + 2 * MARGIN))
  }
  const show = (wanted: Wanted) => {
    const key = JSON.stringify(wanted.bounds)
    if (shown && shown.tone === wanted.tone) {
      if (shown.key !== key) {
        shown.key = key
        void place(shown.window, wanted.bounds).catch(() => undefined)
      }
      return
    }
    close()
    const window = openAppWindow(LABEL, {
      url: frameUrl(wanted.tone),
      transparent: true,
      decorations: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focus: false,
      focusable: false,
      resizable: false,
      shadow: false,
      visible: false
    })
    shown = { window, tone: wanted.tone, key }
    void window.once('tauri://created', async () => {
      await window.setIgnoreCursorEvents(true)
      await place(window, wanted.bounds)
      await window.show()
    })
  }
  const follow = () => {
    const wanted = wantedFrame()
    if (wanted) {
      if (linger) clearTimeout(linger)
      linger = null
      last = wanted
      show(wanted)
    } else if (shown && !linger) {
      linger = setTimeout(() => {
        linger = null
        if (!wantedFrame()) close()
        else if (last) show(last)
      }, LINGER_MS)
    }
  }
  follow()
  const stop = subscribeThreads(follow)
  return () => {
    stop()
    if (linger) clearTimeout(linger)
    close()
  }
}

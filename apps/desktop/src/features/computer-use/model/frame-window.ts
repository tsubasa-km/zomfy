import { isTauri } from '@tauri-apps/api/core'
import { PhysicalPosition, PhysicalSize } from '@tauri-apps/api/dpi'
import { availableMonitors } from '@tauri-apps/api/window'
import type { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { LOCAL_HOST } from '@/daemon/hosts'
import { openAppWindow } from '@/features/layout'
import { getThreads, subscribeThreads } from '@/features/threads'
import { operatingThreads } from './selectors'

// The glowing frame around the window an agent operates (docs/specs/computer-use.md, "What the person
// sees"): a transparent, click-through, always-on-top window of its own, around the target's bounds on
// this computer; with the whole screen, one such window around every monitor. Pulsing while a call runs, amber while a card waits; it stays a moment after a call,
// so a run of calls reads as one. Only the main window keeps it, and only in the Tauri app.

const LABEL = 'computer-frame'
/** How far outside the window the frame is drawn, in physical pixels. */
const MARGIN = 6
/** How far inside a monitor its frame is drawn: one that covers it all would count as a full-screen app to Windows. */
const INSET = 1
const LINGER_MS = 1500

type Tone = 'acting' | 'asking'
interface Bounds {
  x: number
  y: number
  width: number
  height: number
}
interface Wanted {
  tone: Tone
  around: Bounds | 'screens'
}

/** What the frame should show now: the asking chat first, then the acting one; null for none. */
export function wantedFrame(threads = getThreads()): Wanted | null {
  const local = operatingThreads(threads).filter((t) => t.hostId === LOCAL_HOST && (t.wholeScreen || (t.target && !t.target.minimized)))
  const chosen = local.find((t) => t.activity === 'asking') ?? local[0]
  if (!chosen) return null
  return { tone: chosen.activity, around: chosen.target && !chosen.wholeScreen ? chosen.target.bounds : 'screens' }
}

export function frameUrl(tone: Tone): string {
  return `computer-frame.html?tone=${tone}`
}

function grown(bounds: Bounds, by: number): Bounds {
  return { x: bounds.x - by, y: bounds.y - by, width: bounds.width + 2 * by, height: bounds.height + 2 * by }
}

/** Where the frames go, in physical pixels: around the window, or just inside every monitor. */
export async function framePlaces(around: Wanted['around'], monitors: typeof availableMonitors = availableMonitors): Promise<Bounds[]> {
  if (around !== 'screens') return [grown(around, MARGIN)]
  return (await monitors()).map(({ position, size }) => grown({ x: position.x, y: position.y, width: size.width, height: size.height }, -INSET))
}

export function startComputerUseFrame(): () => void {
  if (!isTauri()) return () => undefined
  let shown: { windows: WebviewWindow[]; tone: Tone; around: Wanted['around'] } | null = null
  let linger: ReturnType<typeof setTimeout> | null = null
  let last: Wanted | null = null

  const close = () => {
    for (const window of shown?.windows ?? []) void window.close().catch(() => undefined)
    shown = null
  }
  const place = async (window: WebviewWindow, at: Bounds) => {
    await window.setPosition(new PhysicalPosition(at.x, at.y))
    await window.setSize(new PhysicalSize(at.width, at.height))
  }
  const open = (tone: Tone, at: Bounds, index: number): WebviewWindow => {
    const window = openAppWindow(index === 0 ? LABEL : `${LABEL}-${index}`, {
      url: frameUrl(tone),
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
    void window.once('tauri://created', async () => {
      await window.setIgnoreCursorEvents(true)
      await place(window, at)
      await window.show()
    })
    return window
  }
  const show = async ({ tone, around }: Wanted) => {
    const was = shown
    if (was?.tone === tone && JSON.stringify(was.around) === JSON.stringify(around)) return
    // The same frame follows its window; another tone or the whole screen takes new ones.
    const moves = was?.tone === tone && was.windows.length === 1 && was.around !== 'screens' && around !== 'screens'
    if (!moves) close()
    const now = { windows: moves ? was.windows : [], tone, around }
    shown = now
    const places = await framePlaces(around)
    if (shown !== now) return
    if (moves) await place(now.windows[0]!, places[0]!)
    else now.windows = places.map((at, index) => open(tone, at, index))
  }
  const follow = () => {
    const wanted = wantedFrame()
    if (wanted) {
      if (linger) clearTimeout(linger)
      linger = null
      last = wanted
      void show(wanted).catch(() => undefined)
    } else if (shown && !linger) {
      linger = setTimeout(() => {
        linger = null
        if (!wantedFrame()) close()
        else if (last) void show(last).catch(() => undefined)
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

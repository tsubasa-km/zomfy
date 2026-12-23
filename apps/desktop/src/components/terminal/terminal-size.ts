import { HARNESS_METHODS, readyForResize, resizeAsConsole } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { getState } from '@/session-store'
import type { LiveTerminal } from './terminal-instances'
import { fitKeepingSelection } from './terminal-selection'

/** How long a pane's size must hold still before the PTY gets it. */
const SETTLE_MS = 80

/** Input and resizes stop once a terminal is closed or its shell exited; the daemon would refuse them. */
export function isRunning(terminalId: string): boolean {
  return getState().terminals.some((t) => t.id === terminalId && t.exitCode === null)
}

/** Whether a Windows console draws the terminal's screen, now and after each resize. */
function drawnByConpty(live: LiveTerminal): boolean {
  return live.conpty && isRunning(live.terminalId)
}

/** The size the view has room for, when it is not the terminal's already. */
function newSize({ xterm, fit }: LiveTerminal): { cols: number; rows: number } | null {
  const size = fit.proposeDimensions()
  if (!size || !(size.cols > 0 && size.rows > 0) || (size.cols === xterm.cols && size.rows === xterm.rows)) return null
  return size
}

function fitToView(live: LiveTerminal): void {
  const { xterm } = live
  const size = newSize(live)
  if (!size) return
  fitKeepingSelection(xterm, { fit: () => resizeAsConsole(xterm, size.cols, size.rows, drawnByConpty(live)) })
}

/** Sends the xterm's size to the PTY when it differs from what the PTY last got. */
function syncPtySize(live: LiveTerminal): void {
  const { cols, rows } = live.xterm
  if (!isRunning(live.terminalId) || (live.ptySize?.cols === cols && live.ptySize.rows === rows)) return
  live.ptySize = { cols, rows }
  void harnessRequest(HARNESS_METHODS.terminalResize, { terminalId: live.terminalId, cols, rows }).catch(() => {
    live.ptySize = null
  })
}

export interface TerminalSizing {
  /** Fits the terminal to its view now, after a change of font or line height. */
  apply: () => void
  stop: () => void
}

/** Keeps a shown terminal and its PTY the size of `view`, from when its earlier output is drawn. */
export function sizeTerminalTo(live: LiveTerminal, view: HTMLElement): TerminalSizing {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const visible = () => view.clientWidth > 0 && view.clientHeight > 0
  const apply = () => void fitAndSync()
  const fitAndSync = async () => {
    await live.replayed
    if (stopped || !visible()) return
    if (newSize(live)) {
      await readyForResize(live.xterm, drawnByConpty(live))
      if (stopped || !visible()) return
      fitToView(live)
    }
    syncPtySize(live)
  }
  // Fires once on showing too, so a terminal hidden while its pane changed size fits it again.
  const observer = new ResizeObserver(() => {
    if (!visible()) return
    // A Unix screen reflows on every frame. ConPTY draws its screen again for each size it is told, so
    // the xterm takes only those sizes.
    if (live.ready && !drawnByConpty(live)) fitToView(live)
    clearTimeout(timer)
    timer = setTimeout(apply, SETTLE_MS)
  })
  observer.observe(view)
  apply()
  return {
    apply,
    stop: () => {
      stopped = true
      clearTimeout(timer)
      observer.disconnect()
    }
  }
}

// A terminal's recent output with the sizes it was written at. A program places text for the size
// its terminal has, so the same output drawn at another size overwrites itself and loses lines.

export interface TerminalReplayPart {
  cols: number
  rows: number
  /** What the terminal printed while it had this size. */
  data: string
}

export interface TerminalReplay {
  /** Oldest first; the last part's size is the terminal's own. */
  parts: TerminalReplayPart[]
  /** The Windows build whose console (ConPTY) draws the terminal; null for a Unix one. */
  conptyBuild: number | null
}

/** What the functions here use of an xterm, windowed or headless. */
export interface ReplayTerminal {
  readonly cols: number
  readonly rows: number
  readonly buffer: {
    readonly active: {
      readonly type: 'normal' | 'alternate'
      readonly baseY: number
      readonly cursorX: number
      readonly cursorY: number
      getLine(y: number): { readonly isWrapped: boolean } | undefined
    }
  }
  options: { windowsPty?: { backend?: 'conpty' | 'winpty'; buildNumber?: number } }
  resize(cols: number, rows: number): void
  registerMarker(cursorYOffset?: number): { readonly line: number; dispose(): void } | undefined
  write(data: string, callback?: () => void): void
}

/** Resolves once everything written so far is on the terminal's screen. */
export function terminalWritten(term: Pick<ReplayTerminal, 'write'>): Promise<void> {
  return new Promise((resolve) => term.write('', resolve))
}

/** Tells the xterm which console draws it, so new rows are added below rather than taken from the scrollback. */
export function setConptyBuild(term: Pick<ReplayTerminal, 'options'>, conptyBuild: number | null): void {
  if (conptyBuild !== null) term.options.windowsPty = { backend: 'conpty', buildNumber: conptyBuild }
}

/**
 * Before `resizeAsConsole`: draws what is still waiting at the old size, and, where ConPTY's top line
 * is the rest of a line that began above it, ends that line there. ConPTY knows only the rest, while
 * xterm would join it to its beginning in a wider terminal, for ConPTY to draw over. Clearing a line
 * from its first column is what ends the one before; ConPTY draws it again after the resize.
 */
export async function readyForResize(term: ReplayTerminal, conpty: boolean): Promise<void> {
  await terminalWritten(term)
  const screen = term.buffer.active
  if (!conpty || screen.type !== 'normal' || !screen.getLine(screen.baseY)?.isWrapped) return
  await new Promise<void>((resolve) => term.write('\x1b7\x1b[H\x1b[K\x1b8', resolve))
}

/**
 * Resizes an xterm as its console does. ConPTY keeps its top line, scrolls out only what no longer
 * fits above the cursor, and then draws its whole screen again. xterm on its own takes lines back from
 * the scrollback when wrapped ones join, and scrolls lines out before it uses the blank rows below:
 * ConPTY would draw over the first and draw the second twice.
 */
export function resizeAsConsole(term: ReplayTerminal, cols: number, rows: number, conpty: boolean): void {
  const before = term.buffer.active
  if (!conpty || before.type !== 'normal') return term.resize(cols, rows)
  // Where the cursor is in its line, which may wrap otherwise: xterm leaves it on the row it was on.
  let wraps = 0
  while (before.getLine(before.baseY + before.cursorY - wraps)?.isWrapped) wraps++
  const offset = wraps * term.cols + Math.min(before.cursorX, term.cols - 1)
  const topMark = term.registerMarker(-before.cursorY)
  const lineMark = term.registerMarker(-wraps)
  if (!topMark || !lineMark) return term.resize(cols, rows)
  term.resize(cols, term.rows)
  const { baseY, cursorY } = term.buffer.active
  const cursorLine = baseY + cursorY
  const top = Math.max(topMark.line, lineMark.line + Math.floor(offset / cols) - rows + 1)
  topMark.dispose()
  lineMark.dispose()
  // With the cursor on the last row, fewer rows scroll lines out; more rows take them back only while
  // xterm does not know of ConPTY, whose new rows are blank ones below.
  term.resize(cols, cursorY + 1)
  const { windowsPty } = term.options
  term.options.windowsPty = {}
  term.resize(cols, Math.max(1, cursorLine - top + 1))
  term.options.windowsPty = windowsPty
  term.resize(cols, rows)
}

/** Draws a replay on a new xterm, each part at the size it was written at. */
export async function drawTerminalReplay(term: ReplayTerminal, replay: TerminalReplay): Promise<void> {
  setConptyBuild(term, replay.conptyBuild)
  for (const { cols, rows, data } of replay.parts) {
    await readyForResize(term, replay.conptyBuild !== null)
    resizeAsConsole(term, cols, rows, replay.conptyBuild !== null)
    term.write(data)
  }
  await terminalWritten(term)
}

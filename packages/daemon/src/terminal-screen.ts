import { Terminal } from '@xterm/headless'
import { drawTerminalReplay, readyForResize, resizeAsConsole, terminalWritten, type TerminalReplay } from '@zomfy/protocol'
import type { TerminalManager } from './terminal-manager.ts'

// What a terminal shows, kept as text on the host for agents (terminal_read): a headless xterm per
// terminal an agent has looked at, fed the same output the windows draw, so full-screen programs
// and redrawn prompts read as they look rather than as the raw stream.

const SCROLLBACK = 1000

interface Screen {
  term: Terminal
  conpty: boolean
  /** Output and resizes happen one after another: output drawn at another size than its own loses lines. */
  drawn: Promise<void>
}

export interface ScreenText {
  /** The last lines, trailing blank lines dropped. */
  lines: string[]
  /** The line the cursor is on: where a prompt waits for input. */
  cursorLine: string
}

/** A prompt for something only the person should type. */
const SECRET_PROMPT = /(password|passphrase|passcode|パスワード|\bpin\b|verification code|one-time code|otp)[^\n]*[:：?]\s*$/i

export function asksForSecret(cursorLine: string): boolean {
  return SECRET_PROMPT.test(cursorLine)
}

export class TerminalScreens {
  private readonly screens = new Map<string, Screen>()
  private readonly lastOutput = new Map<string, number>()

  constructor(private readonly source: { replay(terminalId: string): TerminalReplay }) {}

  /** Every output chunk, so a screen an agent reads later stays current. */
  feed(terminalId: string, data: string): void {
    this.lastOutput.set(terminalId, Date.now())
    this.draw(terminalId, ({ term }) => term.write(data))
  }

  /** The terminal has this size from now on. */
  resize(terminalId: string, cols: number, rows: number): void {
    this.draw(terminalId, async ({ term, conpty }) => {
      await readyForResize(term, conpty)
      resizeAsConsole(term, cols, rows, conpty)
    })
  }

  private draw(terminalId: string, change: (screen: Screen) => void | Promise<void>): void {
    const screen = this.screens.get(terminalId)
    if (!screen) return
    screen.drawn = screen.drawn.then(async () => {
      // Forgotten meanwhile: its xterm is disposed and would never answer.
      if (this.screens.get(terminalId) !== screen) return
      await change(screen)
      await terminalWritten(screen.term)
    })
  }

  lastOutputAt(terminalId: string): number {
    return this.lastOutput.get(terminalId) ?? 0
  }

  forget(terminalId: string): void {
    this.screens.get(terminalId)?.term.dispose()
    this.screens.delete(terminalId)
    this.lastOutput.delete(terminalId)
  }

  /** Keeps only the screens of terminals that still exist. */
  retain(terminalIds: Iterable<string>): void {
    const live = new Set(terminalIds)
    for (const id of [...this.screens.keys(), ...this.lastOutput.keys()]) if (!live.has(id)) this.forget(id)
  }

  async read(terminalId: string, count: number): Promise<ScreenText> {
    const screen = this.screenOf(terminalId)
    await screen.drawn
    const buffer = screen.term.buffer.active
    const all: string[] = []
    for (let i = 0; i < buffer.length; i++) all.push(buffer.getLine(i)?.translateToString(true) ?? '')
    const cursorLine = all[buffer.baseY + buffer.cursorY] ?? ''
    const end = Math.max(buffer.baseY + buffer.cursorY + 1, lastNonBlank(all) + 1)
    return { lines: all.slice(Math.max(0, end - count), end), cursorLine }
  }

  private screenOf(terminalId: string): Screen {
    const kept = this.screens.get(terminalId)
    if (kept) return kept
    const replay = this.source.replay(terminalId)
    const term = new Terminal({ scrollback: SCROLLBACK, allowProposedApi: true })
    const screen = { term, conpty: replay.conptyBuild !== null, drawn: drawTerminalReplay(term, replay) }
    this.screens.set(terminalId, screen)
    return screen
  }
}

/** The screens of a host's terminals, kept current with their output, sizes and closing. */
export function followTerminals(terminals: TerminalManager): TerminalScreens {
  const screens = new TerminalScreens(terminals)
  terminals.onOutput((terminalId, data) => screens.feed(terminalId, data))
  terminals.onResize((terminalId, cols, rows) => screens.resize(terminalId, cols, rows))
  terminals.onChange((list) => screens.retain(list.map((t) => t.id)))
  return screens
}

function lastNonBlank(lines: string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i]!.trim()) return i
  return -1
}

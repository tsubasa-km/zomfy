import { describe, expect, test } from 'bun:test'
import { release } from 'node:os'
import { Terminal } from '@xterm/headless'
import { drawTerminalReplay, readyForResize, resizeAsConsole, setConptyBuild, terminalWritten } from '@zomfy/protocol'
import { ReplayBuffer } from './terminal-replay.ts'
import { OscScanner } from './terminal-osc.ts'

describe('ReplayBuffer', () => {
  test('keeps the last `limit` characters however the output arrived', () => {
    const buffer = new ReplayBuffer(10, 80, 24)
    let all = ''
    for (let i = 0; i < 50; i++) {
      const piece = `${i},`
      buffer.append(piece)
      all += piece
      expect(buffer.text()).toBe(all.slice(-10))
    }
  })

  test('is empty until something is written, and ignores empty writes', () => {
    const buffer = new ReplayBuffer(10, 80, 24)
    expect(buffer.text()).toBe('')
    buffer.append('')
    buffer.append('abc')
    expect(buffer.text()).toBe('abc')
  })

  test('says which size each stretch was written at, the current one last', () => {
    const buffer = new ReplayBuffer(100, 120, 30)
    buffer.resize(88, 13)
    buffer.append('ab')
    buffer.append('c')
    buffer.resize(100, 20)
    buffer.resize(140, 40)
    expect(buffer.parts()).toEqual([{ cols: 88, rows: 13, data: 'abc' }, { cols: 140, rows: 40, data: '' }])
    expect(buffer.text()).toBe('abc')
  })

  test('drops the oldest output across sizes, and never the current size', () => {
    const buffer = new ReplayBuffer(4, 80, 24)
    buffer.append('old')
    buffer.resize(90, 24)
    buffer.append('123')
    buffer.resize(100, 24)
    expect(buffer.parts()).toEqual([{ cols: 80, rows: 24, data: 'd' }, { cols: 90, rows: 24, data: '123' }, { cols: 100, rows: 24, data: '' }])
    buffer.append('456789')
    expect(buffer.parts()).toEqual([{ cols: 100, rows: 24, data: '6789' }])
  })
})

/** A terminal's lines as printed: wrapped rows joined, blank ones left out. */
function linesOf(term: Terminal): string[] {
  const lines: string[] = []
  const buffer = term.buffer.active
  for (let i = 0; i < buffer.length; i++) {
    const row = buffer.getLine(i)!
    if (row.isWrapped) lines[lines.length - 1] += row.translateToString(true)
    else lines.push(row.translateToString(true))
  }
  return lines.map((l) => l.trimEnd()).filter((l) => l !== '')
}

const rows = (from: number, to: number, width: number) => Array.from({ length: to - from + 1 }, (_, i) => `row ${from + i} ${'x'.repeat(width)} end`)

describe('drawing a replay', () => {
  /** What ConPTY sends: 12 rows wrapped at 88 columns, then, made wider, its own screen from its top line. */
  const widened = {
    conptyBuild: 26300,
    parts: [
      { cols: 88, rows: 13, data: `${rows(1, 12, 100).join('\r\n')}\r\n$ ` },
      { cols: 140, rows: 40, data: `\x1b[H${rows(7, 12, 100).map((l) => `${l}\x1b[K\r\n`).join('')}$ \x1b[K` }
    ]
  }

  test('keeps the lines that scrolled off before the terminal grew', async () => {
    const term = new Terminal({ scrollback: 1000, allowProposedApi: true })
    await drawTerminalReplay(term, widened)
    expect(linesOf(term)).toEqual([...rows(1, 12, 100), '$'])
    expect([term.cols, term.rows]).toEqual([140, 40])
  })

  test('leaves a Unix terminal to reflow by itself', async () => {
    const term = new Terminal({ scrollback: 1000, allowProposedApi: true })
    await drawTerminalReplay(term, { conptyBuild: null, parts: [widened.parts[0]!, { cols: 140, rows: 40, data: '' }] })
    expect(linesOf(term)).toEqual([...rows(1, 12, 100), '$'])
    expect(term.buffer.active.baseY).toBe(0)
  })

  test.if(process.platform === 'win32')('a real console loses no line, and doubles none, as its terminal changes size', async () => {
    const build = Number(release().split('.')[2])
    const term = new Terminal({ cols: 88, rows: 13, scrollback: 1000, allowProposedApi: true })
    setConptyBuild(term, build)
    const buffer = new ReplayBuffer(1_000_000, 88, 13)
    const decoder = new TextDecoder()
    let lastAt = Date.now()
    const pty = new Bun.Terminal({
      cols: 88,
      rows: 13,
      data: (_, bytes) => {
        lastAt = Date.now()
        const data = decoder.decode(bytes, { stream: true })
        buffer.append(data)
        term.write(data)
      }
    })
    const quiet = async () => {
      lastAt = Date.now()
      while (Date.now() - lastAt < 400) await Bun.sleep(20)
      await terminalWritten(term)
    }
    const print = `for (let i = 1; i <= 40; i++) console.log("row " + i + " " + "x".repeat(100) + " end"); process.stdout.write("$".repeat(78)); setInterval(() => {}, 1000)`
    const proc = Bun.spawn([process.execPath, '-e', print], { terminal: pty })
    try {
      while (!linesOf(term).some((l) => l.endsWith('$$$'))) await Bun.sleep(50)
      await quiet()
      for (const [cols, height] of [[140, 40], [88, 13], [88, 40], [150, 20], [70, 20], [144, 49], [70, 21], [144, 49]] as const) {
        await readyForResize(term, true)
        resizeAsConsole(term, cols, height, true)
        buffer.resize(cols, height)
        pty.resize(cols, height)
        await quiet()
        // A line cut by the console's top edge stays cut there, as the console knows only its rest.
        expect(linesOf(term).join('')).toBe(rows(1, 40, 100).join('') + '$'.repeat(78))
      }
      const replayed = new Terminal({ scrollback: 1000, allowProposedApi: true })
      await drawTerminalReplay(replayed, { parts: buffer.parts(), conptyBuild: build })
      expect(linesOf(replayed)).toEqual(linesOf(term))
    } finally {
      proc.kill()
      pty.close()
    }
  }, 20_000)
})

describe('OscScanner', () => {
  test('finds a title split across reads after plain output', () => {
    const scanner = new OscScanner()
    expect(scanner.scan('plain output\r\n')).toEqual({})
    expect(scanner.scan('more \x1b]0;my ti')).toEqual({})
    expect(scanner.scan('tle\x07 after')).toEqual({ title: 'my title' })
  })
})

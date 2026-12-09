import { describe, expect, test } from 'bun:test'
import xterm from '@xterm/xterm'
import { CURSOR_WAKE } from '../src/lib/terminal-sequences.ts'

// The xterm the app draws with, without a DOM: it parses what it is written all the same.
function screenAfter(chunks: string[]): Promise<string> {
  const term = new xterm.Terminal({ cols: 80, rows: 5, allowProposedApi: true })
  for (const chunk of chunks.slice(0, -1)) term.write(chunk)
  return new Promise((resolve) =>
    term.write(chunks.at(-1) ?? '', () => {
      const text = term.buffer.active.getLine(0)?.translateToString(true) ?? ''
      term.dispose()
      resolve(text)
    })
  )
}

describe('the cursor wake a new terminal is written first', () => {
  const prompt = 'me@host:~$ '

  test('is handled as control codes, not printed (issue #42)', async () => {
    expect(await screenAfter([CURSOR_WAKE + prompt])).toBe(prompt)
    expect(await screenAfter([CURSOR_WAKE, prompt])).toBe(prompt)
  })

  test('is handled when it arrives split across two chunks', async () => {
    // Inside the second sequence, and right after its ESC.
    const inside = CURSOR_WAKE.length - 3
    expect(await screenAfter([CURSOR_WAKE.slice(0, inside), CURSOR_WAKE.slice(inside) + prompt])).toBe(prompt)
    const afterEsc = CURSOR_WAKE.lastIndexOf('\x1b') + 1
    expect(await screenAfter([CURSOR_WAKE.slice(0, afterEsc), CURSOR_WAKE.slice(afterEsc) + prompt])).toBe(prompt)
  })
})

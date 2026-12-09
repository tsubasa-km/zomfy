import { describe, expect, test } from 'bun:test'
import { bracketedPasteOn, pastedLinesInput } from './terminal-paste.ts'

describe('bracketedPasteOn', () => {
  test('follows the last switch in the output', () => {
    expect(bracketedPasteOn('')).toBe(false)
    expect(bracketedPasteOn('\x1b[?2004hme@host:~$ ')).toBe(true)
    expect(bracketedPasteOn('\x1b[?2004h$ ls\r\n\x1b[?2004l\r')).toBe(false)
    expect(bracketedPasteOn('\x1b[?2004h$ ls\r\n\x1b[?2004l\ra b\r\n\x1b[?2004h$ ')).toBe(true)
  })
})

describe('pastedLinesInput', () => {
  test('one bracketed paste, then Enter, when the shell turned it on', () => {
    expect(pastedLinesInput(['cd app', 'npm test'], true)).toBe('\x1b[200~cd app\rnpm test\x1b[201~\r')
    expect(pastedLinesInput(['npm test'], true)).toBe('\x1b[200~npm test\x1b[201~\r')
  })

  test('each line typed with its own Enter otherwise', () => {
    expect(pastedLinesInput(['cd app', 'npm test'], false)).toBe('cd app\rnpm test\r')
    expect(pastedLinesInput(['dir'], false)).toBe('dir\r')
  })

  test('the lines go as written: no group or block around them', () => {
    for (const bracketed of [true, false]) {
      const input = pastedLinesInput(['$x = 1', 'echo $x'], bracketed)
      expect(input).not.toContain('{')
      expect(input).toContain('$x = 1\recho $x')
    }
  })
})

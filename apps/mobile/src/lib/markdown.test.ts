import { describe, expect, test } from 'bun:test'
import { openableUrl, parseBlocks, parseInline } from './markdown'

describe('markdown blocks', () => {
  test('headings, paragraphs, code, lists, quotes, tables and rules', () => {
    const blocks = parseBlocks(
      [
        '# Title',
        'First line',
        'second line',
        '',
        '```ts',
        'const a = 1',
        '',
        'const b = 2',
        '```',
        '- one',
        '- two',
        '  wrapped',
        '3. three',
        '4. four',
        '> quoted',
        '> more',
        '| a | b |',
        '|---|---|',
        '| 1 | 2 |',
        '---',
        'end'
      ].join('\n')
    )
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'paragraph', text: 'First line\nsecond line' },
      { kind: 'code', lang: 'ts', text: 'const a = 1\n\nconst b = 2' },
      { kind: 'list', ordered: false, start: 1, items: ['one', 'two wrapped'] },
      { kind: 'list', ordered: true, start: 3, items: ['three', 'four'] },
      { kind: 'quote', text: 'quoted\nmore' },
      { kind: 'table', text: '| a | b |\n|---|---|\n| 1 | 2 |' },
      { kind: 'rule' },
      { kind: 'paragraph', text: 'end' }
    ])
  })

  test('an unclosed fence runs to the end; CRLF reads as LF', () => {
    expect(parseBlocks('text\r\n```\r\ncode')).toEqual([
      { kind: 'paragraph', text: 'text' },
      { kind: 'code', lang: '', text: 'code' }
    ])
    expect(parseBlocks('')).toEqual([])
  })
})

describe('markdown inline', () => {
  test('code, bold, italic and links; snake_case stays as written', () => {
    expect(parseInline('Run `git status` **now**, *then* see [docs](https://x.dev) for my_var_name')).toEqual([
      { text: 'Run ' },
      { text: 'git status', code: true },
      { text: ' ' },
      { text: 'now', bold: true },
      { text: ', ' },
      { text: 'then', italic: true },
      { text: ' see ' },
      { text: 'docs', url: 'https://x.dev' },
      { text: ' for my_var_name' }
    ])
    expect(parseInline('2 * 3 * 4')).toEqual([{ text: '2 * 3 * 4' }])
    expect(parseInline('')).toEqual([])
  })

  test('a Zomfy mention reads as its sigil and label and keeps what it names; older tokens read the same', () => {
    expect(parseInline('see [Fix the build](zomfy://thread/s-1) and [main](zomfy://branch/main)')).toEqual([
      { text: 'see ' },
      { text: '#Fix the build', mention: { kind: 'thread', ref: 's-1' } },
      { text: ' and ' },
      { text: '#main', mention: { kind: 'branch', ref: 'main' } }
    ])
    expect(parseInline('[Review](zomfy://run/run%2F7)')).toEqual([{ text: '#Review', mention: { kind: 'run', ref: 'run/7' } }])
    expect(parseInline('[app.ts](zomfy://file/src/app.ts)')).toEqual([{ text: '@src/app.ts', mention: { kind: 'file', ref: 'src/app.ts' } }])
    expect(parseInline('ask @project:zomfy now')).toEqual([{ text: 'ask #zomfy now' }])
  })

  test('only web and mail links open from the phone', () => {
    expect(openableUrl('https://example.com')).toBe(true)
    expect(openableUrl('mailto:a@b.c')).toBe(true)
    expect(openableUrl('file:///etc/passwd')).toBe(false)
    expect(openableUrl('zomfy://thread/1')).toBe(false)
  })
})

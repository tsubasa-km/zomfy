import { describe, expect, test } from 'bun:test'
import { mentionLink, mentionsToPlainText } from '@zomfy/protocol'
import { markdownExcerpt } from '../src/lib/markdown-excerpt.ts'

// docs/specs/mention-sigils.md: wherever text is shown plainly, a mention is its sigil and label.

describe('mentionsToPlainText', () => {
  test('each kind reads as its sigil and label; a file or folder by its path', () => {
    const text = [
      mentionLink('branch', 'main', 'main'),
      mentionLink('skill', 'drawio', 'drawio'),
      mentionLink('file', 'src/app.ts', 'app.ts'),
      mentionLink('folder', 'docs/specs', 'specs'),
      mentionLink('thread', 't-1', 'Fix [the] cart'),
      mentionLink('mcp', 'github', 'github'),
      mentionLink('run', 'r-1', '移植ループ: 共通'),
      mentionLink('worktree', 'ws-1', 'feat-x')
    ].join(' ')
    expect(mentionsToPlainText(text)).toBe('#main $drawio @src/app.ts @docs/specs #Fix [the] cart $github #移植ループ: 共通 #feat-x')
  })

  test('the older tokens read the same way', () => {
    expect(mentionsToPlainText('see @thread:Fix%20%232#t-1, @mcp:claude.ai%20Gmail and @run:Lane%20D#r-1 or @project:acp%20harness')).toBe(
      'see #Fix #2, $claude.ai Gmail and #Lane D or #acp harness'
    )
  })

  test('other text is left alone', () => {
    const text = 'mail me@example.com, see [docs](https://x.y), pay $5, @src/a.ts'
    expect(mentionsToPlainText(text)).toBe(text)
  })
})

test("the dashboard's excerpt shows mentions as sigil and label", () => {
  expect(markdownExcerpt(`**Done.** Compared ${mentionLink('branch', 'main', 'main')} with ${mentionLink('file', 'src/app.ts', 'app.ts')}.`)).toBe(
    'Done. Compared #main with @src/app.ts.'
  )
})

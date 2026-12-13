// The small Markdown subset the phone draws in replies (docs/specs/mobile/catch-up-2026-12.md,
// change 2, decision 4): headings, paragraphs, fenced code, flat lists, quotes, rules and tables
// (drawn as monospace); inline code, bold, italic and links. No React Native imports, so it is
// tested with bun; src/ui/Markdown.tsx draws it.

import { mentionsToPlainText, parseMentionLinks, type MentionLinkKind } from '@zomfy/protocol'

export type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; text: string }
  | { kind: 'rule' }

/** A Zomfy mention (`[label](zomfy://<kind>/<ref>)`, docs/specs/mention-sigils.md), drawn as its sigil and label. */
export type Mention = { kind: MentionLinkKind; ref: string }

export type Span = { text: string; bold?: true; italic?: true; code?: true; url?: string; mention?: Mention }

const FENCE = /^\s*(```+|~~~+)\s*([\w+-]*)/
const HEADING = /^(#{1,6})\s+(.*)$/
const BULLET = /^\s*[-*+]\s+(.*)$/
const NUMBERED = /^\s*(\d+)[.)]\s+(.*)$/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/

export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const fence = FENCE.exec(line)
    if (fence) {
      const close = fence[1]!
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith(close)) body.push(lines[i++]!)
      i++ // the closing fence, or the end
      blocks.push({ kind: 'code', lang: fence[2] ?? '', text: body.join('\n') })
      continue
    }
    if (!line.trim()) {
      i++
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]!.trim() })
      i++
      continue
    }
    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' })
      i++
      continue
    }
    if (line.trimStart().startsWith('|')) {
      const rows: string[] = []
      while (i < lines.length && lines[i]!.trimStart().startsWith('|')) rows.push(lines[i++]!.trim())
      blocks.push({ kind: 'table', text: rows.join('\n') })
      continue
    }
    if (line.trimStart().startsWith('>')) {
      const quoted: string[] = []
      while (i < lines.length && lines[i]!.trimStart().startsWith('>')) quoted.push(lines[i++]!.trimStart().replace(/^>\s?/, ''))
      blocks.push({ kind: 'quote', text: quoted.join('\n') })
      continue
    }
    const bullet = BULLET.exec(line)
    const numbered = NUMBERED.exec(line)
    if (bullet || numbered) {
      const ordered = !bullet
      const items: string[] = []
      while (i < lines.length) {
        const current = lines[i]!
        const item = ordered ? NUMBERED.exec(current) : BULLET.exec(current)
        if (item) {
          items.push((ordered ? item[2] : item[1])!)
        } else if (current.trim() && /^\s+/.test(current) && items.length > 0) {
          items[items.length - 1] += ` ${current.trim()}` // a wrapped line of the item above
        } else {
          break
        }
        i++
      }
      blocks.push({ kind: 'list', ordered, start: numbered ? Number(numbered[1]) : 1, items })
      continue
    }
    const paragraph: string[] = []
    while (i < lines.length) {
      const current = lines[i]!
      if (!current.trim() || FENCE.test(current) || HEADING.test(current) || RULE.test(current) || BULLET.test(current) || NUMBERED.test(current) || current.trimStart().startsWith('|') || current.trimStart().startsWith('>')) break
      paragraph.push(current.trim())
      i++
    }
    blocks.push({ kind: 'paragraph', text: paragraph.join('\n') })
  }
  return blocks
}

// Inline: `code`, **bold** / __bold__, *italic*, [label](url). Underscore italics are left alone, so
// snake_case names stay as written.
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\[([^\]\n]+)\]\(([^)\s]+)\)|\*([^*\s][^*\n]*?)\*/g

export function parseInline(text: string): Span[] {
  const spans: Span[] = []
  let last = 0
  // Plain text keeps the older mention tokens readable (`@thread:…` as `#…`).
  const plain = (part: string) => spans.push({ text: mentionsToPlainText(part) })
  for (const match of text.matchAll(INLINE)) {
    const at = match.index ?? 0
    if (at > last) plain(text.slice(last, at))
    const [whole, code, bold, bold2, label, url, italic] = match
    if (code !== undefined) spans.push({ text: code, code: true })
    else if (bold !== undefined || bold2 !== undefined) spans.push({ text: (bold ?? bold2)!, bold: true })
    else if (label !== undefined) spans.push(linkSpan(whole, label, url!))
    else if (italic !== undefined) spans.push({ text: italic, italic: true })
    last = at + match[0].length
  }
  if (last < text.length) plain(text.slice(last))
  return spans
}

/** A link; a Zomfy mention reads as its sigil and label, and keeps what it names. */
function linkSpan(whole: string, label: string, url: string): Span {
  if (!url.startsWith('zomfy://')) return { text: label, url }
  const [link] = parseMentionLinks(whole)
  if (!link) return { text: label }
  return { text: mentionsToPlainText(whole), mention: { kind: link.kind, ref: link.ref } }
}

/** Whether the phone may open a link itself: web pages and mail only. */
export const openableUrl = (url: string): boolean => /^(https?:|mailto:)/i.test(url)

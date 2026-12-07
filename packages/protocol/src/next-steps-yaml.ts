// Reads the small part of YAML a next-steps block is written in (docs/specs/next-steps-card.md):
// four known top keys holding text, lists, and `{ text, run, shell }` items. Not a YAML library: agents
// write text a strict one rejects (an unquoted colon, `- **bold**`, a tab) or cuts (`PR #12` at the
// `#`), and the block is untrusted. Anchors, aliases and tags are only text here, and keys are matched
// against the known ones, never made into object properties. Whatever it cannot place it throws on,
// so the caller can show the block as it was written.

/** An entry of a list: its text, and for a step that is a command, the command and its shell. */
export interface NextStepsEntry {
  text?: string
  run?: string
  shell?: string
}

/** The block's keys as written; a key left out or left empty is an empty list. */
export interface NextStepsFields {
  you: NextStepsEntry[]
  agent: NextStepsEntry[]
  ask: NextStepsEntry[]
  options: NextStepsEntry[]
}

type SectionKey = keyof NextStepsFields
type EntryKey = keyof NextStepsEntry

const SECTION = /^(["']?)(you|agent|ask|options)\1[ ]*[:：][ ]*(.*)$/i
/** `text: …`; an ASCII colon needs a space or the line's end after it, as in YAML. */
const ENTRY_KEY = /^(["']?)(text|run|shell)\1[ ]*(?:：[ ]*|:(?:[ ]+|$))(.*)$/i
const BULLET = /^(?:[-*+•][ ]+|[・－][ ]*|-(?=[^\x00-\x7f])|-$|\d{1,2}[.)][ ]+)/
const BLOCK_SCALAR = /^([|>])[-+0-9]*(?:[ ]+#.*)?$/
/** A flow `[…]` list, not a Markdown link. */
const FLOW_LIST = /^\[(?![^\]]*\]\()/
const FLOW_ENTRY = /^\{\s*(["']?)(text|run|shell)\1\s*[:：]/i
const NOTHING = /^(?:|~|null|none|なし)$/i

interface Line {
  indent: number
  text: string
}

export function readNextStepsYaml(source: string): NextStepsFields {
  const lines = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').map(lineOf)
  const first = lines.find((line) => line.text !== '' && line.text !== '---' && !isComment(line.text))
  if (first?.text.startsWith('{')) return new FlowReader(lines.map((line) => line.text).join('\n')).block()
  const fields: NextStepsFields = { you: [], agent: [], ask: [], options: [] }
  const margin = first?.indent ?? 0
  let section: { key: SectionKey; lines: Line[] } | null = null
  const sections: { key: SectionKey; lines: Line[] }[] = []
  for (const line of lines) {
    const key = SECTION.exec(line.text)
    const name = key?.[2]!.toLowerCase() as SectionKey | undefined
    // The answers may sit under the question, indented as a part of it.
    const starts = name !== undefined && (line.indent <= margin || (name === 'options' && section?.key === 'ask'))
    if (starts) {
      section = { key: name, lines: [{ indent: line.indent, text: key![3]!.trim() }] }
      sections.push(section)
    } else if (line.text === '' || (line.indent <= margin && isComment(line.text))) {
      section?.lines.push({ indent: line.indent, text: '' })
    } else if (section && line.text === '---') throw new Error('A second document')
    else if (line.text === '---') continue
    else if (section && (line.indent > margin || BULLET.test(line.text))) section.lines.push(line)
    else throw new Error(`Not a part of the block: ${line.text}`)
  }
  for (const { key, lines: body } of sections) fields[key].push(...entriesOf(body, key))
  return fields
}

/** Tabs and full-width spaces at a line's start count as indentation. */
function lineOf(raw: string): Line {
  const lead = /^[ \t　]*/.exec(raw)![0]
  const indent = lead.replaceAll('\t', '    ').replaceAll('　', '  ').length
  return { indent, text: raw.slice(lead.length).trimEnd() }
}

function isComment(text: string): boolean {
  return /^#(?:\s|$)/.test(text)
}

/** A section's entries; its first line is what follows the key. */
function entriesOf(lines: Line[], key: SectionKey): NextStepsEntry[] {
  const [head, ...body] = lines as [Line, ...Line[]]
  if (FLOW_LIST.test(head.text) || head.text.startsWith('［')) return new FlowReader(joined(lines)).list()
  if (key === 'ask' && head.text.startsWith('{')) throw new Error('A question is text')
  if (head.text !== '' && !isComment(head.text)) return entryOf(head.text, head.indent, body)
  const rest = body.filter((line) => line.text !== '')
  const first = rest.find((line) => !isComment(line.text))
  if (!first) return []
  if (FLOW_LIST.test(first.text)) return new FlowReader(joined(body)).list()
  if (!BULLET.test(first.text)) return entryOf('', head.indent, body)
  const items: { text: string; indent: number; lines: Line[] }[] = []
  for (const line of body) {
    const bullet = line.indent <= first.indent ? BULLET.exec(line.text) : null
    if (bullet) items.push({ text: line.text.slice(bullet[0].length).trim(), indent: line.indent + bullet[0].length, lines: [] })
    else if (items.length > 0) items.at(-1)!.lines.push(line)
  }
  return items.flatMap((item) => entryOf(item.text, item.indent, item.lines))
}

/** One entry: the text after its bullet (or key), the column that text counts as, and the lines under it. */
function entryOf(head: string, indent: number, under: Line[]): NextStepsEntry[] {
  if (FLOW_ENTRY.test(head)) return [new FlowReader([head, ...under.map((line) => line.text)].join('\n').trim()).entry()]
  const entry: NextStepsEntry = {}
  const lines: Line[] = [{ indent, text: head }, ...under]
  let current: EntryKey = 'text'
  let parts: string[] = []
  const close = (): void => {
    const value = scalar(parts.join(' ').trim())
    if (value) put(entry, current, value)
    parts = []
  }
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    const field = ENTRY_KEY.exec(line.text)
    if (field) {
      close()
      current = field[2]!.toLowerCase() as EntryKey
    } else if (i > 0 && (line.text === '' || isComment(line.text))) continue
    const value = field ? field[3]!.trim() : line.text
    const block = field || i === 0 ? BLOCK_SCALAR.exec(value) : null
    if (block) {
      let end = i + 1
      while (end < lines.length && (lines[end]!.text === '' || lines[end]!.indent > line.indent)) end += 1
      const text = blockText(lines.slice(i + 1, end), block[1] === '>')
      if (text.trim()) put(entry, current, text)
      i = end - 1
      continue
    }
    // Lines run together would be another command than the one meant.
    if (!field && current !== 'text' && parts.length > 0) throw new Error(`A ${current} of several lines needs "|"`)
    if (value) parts.push(value)
  }
  close()
  return NOTHING.test(entry.text ?? '') && entry.run === undefined && entry.shell === undefined ? [] : [entry]
}

function put(entry: NextStepsEntry, key: EntryKey, value: string): void {
  if (entry[key] !== undefined) throw new Error(`${key} is there twice`)
  entry[key] = value
}

/** A `|` or `>` text: its lines without their common indentation. */
function blockText(lines: Line[], folded: boolean): string {
  const indents = lines.filter((line) => line.text !== '').map((line) => line.indent)
  const base = indents.reduce((least, indent) => Math.min(least, indent), Infinity)
  const texts = lines.map((line) => (line.text === '' ? '' : ' '.repeat(line.indent - base) + line.text))
  return texts.join(folded ? ' ' : '\n').trimEnd()
}

function joined(lines: Line[]): string {
  return lines.map((line) => line.text).join('\n').trim()
}

/** A one-line value: what its quotes hold when they are all of it, else the text as it stands. */
function scalar(text: string): string {
  const quoted = quotedAt(text, 0)
  if (!quoted) return text
  const after = text.slice(quoted.end).trim()
  return after === '' || isComment(after) ? quoted.value : text
}

/** The quoted text that starts at `at`, or null when there is none or it does not end. */
function quotedAt(text: string, at: number): { value: string; end: number } | null {
  const quote = text[at]
  if (quote !== '"' && quote !== "'") return null
  for (let i = at + 1; i < text.length; i += 1) {
    if (quote === '"' && text[i] === '\\') i += 1
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i += 1
      else return { value: quote === '"' ? unescaped(text.slice(at + 1, i)) : text.slice(at + 1, i).replaceAll("''", "'"), end: i + 1 }
    }
  }
  return null
}

const ESCAPE = /\\(?:u([0-9a-fA-F]{4})|(["\\/nrt]))/g
const ESCAPED: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', n: '\n', r: '\r', t: '\t' }

/** A double-quoted text's escapes; a Windows path written without them keeps its backslashes. */
function unescaped(text: string): string {
  const path = /(?:^|[^A-Za-z])[A-Za-z]:\\(?!\\)/.test(text) || text.replace(ESCAPE, '').includes('\\')
  if (path) return text.replaceAll('\\"', '"')
  return text.replace(ESCAPE, (_all, hex: string | undefined, char: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : ESCAPED[char]!))
}

/** `[a, b]`, `{ text: a, run: b }`, and a whole block as `{ … }` (JSON too). */
class FlowReader {
  private at = 0

  constructor(private readonly text: string) {}

  block(): NextStepsFields {
    const fields: NextStepsFields = { you: [], agent: [], ask: [], options: [] }
    this.map(/(you|agent|ask|options)/iy, (name) => {
      const key = name as SectionKey
      if (this.peek('[')) fields[key].push(...this.items())
      else fields[key].push(...this.item(',}', /\s*["']?(?:you|agent|ask|options)["']?\s*[:：]/iy))
    })
    this.end()
    return fields
  }

  entry(): NextStepsEntry {
    const entry = this.fields()
    this.end()
    return entry
  }

  list(): NextStepsEntry[] {
    const items = this.items()
    this.end()
    return items
  }

  private items(): NextStepsEntry[] {
    const close = this.text[this.at] === '［' ? '］' : ']'
    this.at += 1
    const items: NextStepsEntry[] = []
    while (!this.peek(close)) {
      items.push(...this.item(`,${close}`))
      if (!this.peek(close)) this.take(',')
    }
    this.take(close)
    return items
  }

  private item(stops: string, next?: RegExp): NextStepsEntry[] {
    this.space()
    if (this.text[this.at] === '{') return [this.fields()]
    const text = this.value(stops, next)
    return NOTHING.test(text) ? [] : [{ text }]
  }

  private fields(): NextStepsEntry {
    const entry: NextStepsEntry = {}
    this.map(/(text|run|shell)/iy, (key) => {
      const value = this.value(',}', /\s*["']?(?:text|run|shell)["']?\s*[:：]|\s*\}/iy)
      if (value) put(entry, key as EntryKey, value)
    })
    return entry
  }

  private map(keys: RegExp, read: (key: string) => void): void {
    this.take('{')
    while (!this.peek('}')) {
      const quote = /["']/.test(this.text[this.at] ?? '') ? this.text[this.at++] : ''
      keys.lastIndex = this.at
      const key = keys.exec(this.text)?.[1]
      if (!key) throw new Error('An unknown key')
      this.at += key.length
      if (quote) this.take(quote)
      if (!this.peek(':')) this.take('：')
      else this.take(':')
      this.space()
      read(key.toLowerCase())
      if (!this.peek('}')) this.take(',')
    }
    this.take('}')
  }

  /**
   * A value up to one of `stops`, brackets inside it kept whole. With `next`, a comma ends it only
   * when that follows: "Update, then restart" is one text.
   */
  private value(stops: string, next?: RegExp): string {
    this.space()
    const quoted = quotedAt(this.text, this.at)
    if (quoted) {
      const after = this.at
      this.at = quoted.end
      if ([...stops].some((stop) => this.peek(stop))) return quoted.value
      this.at = after
    }
    const start = this.at
    let depth = 0
    for (; this.at < this.text.length; this.at += 1) {
      const char = this.text[this.at]!
      if (depth === 0 && stops.includes(char)) {
        if (char !== ',' || !next) break
        next.lastIndex = this.at + 1
        if (next.test(this.text)) break
      } else if ('[{［'.includes(char)) depth += 1
      else if (']}］'.includes(char)) depth -= 1
    }
    return this.text.slice(start, this.at).replace(/\s*\n\s*/g, ' ').trim()
  }

  private space(): void {
    while (/\s/.test(this.text[this.at] ?? '')) this.at += 1
  }

  private peek(char: string): boolean {
    this.space()
    return this.text[this.at] === char
  }

  private take(char: string): void {
    if (!this.peek(char)) throw new Error(`Expected ${char}`)
    this.at += 1
  }

  private end(): void {
    const rest = this.text.slice(this.at).trim()
    if (rest && !isComment(rest)) throw new Error(`More after the end: ${rest.slice(0, 40)}`)
  }
}

// A new file before it has a name (docs/specs/new-untitled-file.md): its tab's name, the path the
// person gives it when saving, and its text, kept as it is typed so it survives a restart.

const PREFIX = 'Untitled-'

/** The smallest Untitled-N from 1 that no open untitled tab has. */
export function nextUntitledName(taken: Iterable<string>): string {
  const used = new Set<number>()
  for (const name of taken) {
    const match = /^Untitled-(\d+)$/.exec(name)
    if (match) used.add(Number(match[1]))
  }
  let n = 1
  while (used.has(n)) n++
  return `${PREFIX}${n}`
}

/** The name the Save dialogs start from. */
export function suggestedFileName(untitledName: string): string {
  return `${untitledName}.txt`
}

export type SavePath = { ok: true; path: string } | { ok: false; reason: 'empty' | 'outside' | 'folder' }

/**
 * A path the person typed, inside the project folder: slashes either way, no leading `./`, no
 * `..` out of it, not absolute, and naming a file rather than a folder.
 */
export function savePathFromInput(input: string): SavePath {
  const trimmed = input.trim().replace(/\\/g, '/')
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) return { ok: false, reason: 'outside' }
  if (trimmed.endsWith('/')) return { ok: false, reason: 'folder' }
  const parts: string[] = []
  for (const part of trimmed.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.length === 0) return { ok: false, reason: 'outside' }
      parts.pop()
      continue
    }
    parts.push(part)
  }
  if (parts.length === 0) return { ok: false, reason: 'empty' }
  return { ok: true, path: parts.join('/') }
}

/**
 * A path a system Save dialog returned, relative to the project folder `root`; null when it is
 * outside it. Windows paths compare without case.
 */
export function relativeToRoot(absolute: string, root: string): string | null {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const file = norm(absolute)
  const base = norm(root)
  const windows = /^[a-zA-Z]:/.test(base) || /^[a-zA-Z]:/.test(file)
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b)
  const head = file.slice(0, base.length)
  if (!same(head, base) || file.charAt(base.length) !== '/') return null
  const rest = savePathFromInput(file.slice(base.length + 1))
  return rest.ok ? rest.path : null
}

// ── The kept text ────────────────────────────────────────────────────────

const STORAGE_PREFIX = 'zomfy.untitled.'
/** Longer text stays in the tab but is not kept across a restart. */
export const KEPT_TEXT_LIMIT = 1024 * 1024
const WRITE_DELAY_MS = 400

export interface TextStore {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
  removeItem: (key: string) => void
}

const live = new Map<string, string>()
const pending = new Map<string, ReturnType<typeof setTimeout>>()

function storage(): TextStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function persist(id: string, text: string, store: TextStore | null): void {
  if (!store) return
  try {
    if (text === '' || text.length > KEPT_TEXT_LIMIT) store.removeItem(STORAGE_PREFIX + id)
    else store.setItem(STORAGE_PREFIX + id, text)
  } catch {
    // A full storage keeps the text in the tab only.
  }
}

/** The untitled tab's text as it is now: what was typed this session, else what was kept. */
export function untitledText(id: string, store: TextStore | null = storage()): string {
  return live.get(id) ?? store?.getItem(STORAGE_PREFIX + id) ?? ''
}

/** Its text changed: known at once here, written to storage a moment later. */
export function setUntitledText(id: string, text: string, store: TextStore | null = storage(), delayMs = WRITE_DELAY_MS): void {
  live.set(id, text)
  clearTimeout(pending.get(id))
  if (delayMs <= 0) {
    pending.delete(id)
    persist(id, text, store)
    return
  }
  pending.set(
    id,
    setTimeout(() => {
      pending.delete(id)
      persist(id, live.get(id) ?? text, store)
    }, delayMs)
  )
}

/** Saved or discarded: nothing of it is kept. */
export function forgetUntitledText(id: string, store: TextStore | null = storage()): void {
  live.delete(id)
  clearTimeout(pending.get(id))
  pending.delete(id)
  try {
    store?.removeItem(STORAGE_PREFIX + id)
  } catch {
    // Nothing kept.
  }
}

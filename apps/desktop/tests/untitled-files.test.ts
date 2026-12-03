import { describe, expect, test } from 'bun:test'
import {
  KEPT_TEXT_LIMIT,
  forgetUntitledText,
  nextUntitledName,
  relativeToRoot,
  savePathFromInput,
  setUntitledText,
  suggestedFileName,
  untitledText,
  type TextStore
} from '../src/lib/untitled-files.ts'

function memoryStore(): TextStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k)
  }
}

describe('untitled names', () => {
  test('the first is Untitled-1, then the next free number', () => {
    expect(nextUntitledName([])).toBe('Untitled-1')
    expect(nextUntitledName(['Untitled-1'])).toBe('Untitled-2')
    expect(nextUntitledName(['Untitled-1', 'Untitled-2'])).toBe('Untitled-3')
  })

  test('a closed one frees its number', () => {
    expect(nextUntitledName(['Untitled-2', 'Untitled-3'])).toBe('Untitled-1')
    expect(nextUntitledName(['Untitled-1', 'Untitled-3'])).toBe('Untitled-2')
  })

  test('other names do not count', () => {
    expect(nextUntitledName(['notes.md', 'Untitled-1.txt', 'Untitled-x'])).toBe('Untitled-1')
  })

  test('the Save dialogs suggest a text file', () => {
    expect(suggestedFileName('Untitled-3')).toBe('Untitled-3.txt')
  })
})

describe('the path typed in the Save dialog', () => {
  test('a name or a path inside the project folder', () => {
    expect(savePathFromInput('notes.md')).toEqual({ ok: true, path: 'notes.md' })
    expect(savePathFromInput('  docs\\notes.md ')).toEqual({ ok: true, path: 'docs/notes.md' })
    expect(savePathFromInput('./docs//notes.md')).toEqual({ ok: true, path: 'docs/notes.md' })
    expect(savePathFromInput('docs/../notes.md')).toEqual({ ok: true, path: 'notes.md' })
  })

  test('nothing, a folder, or a way out of the project folder is refused', () => {
    expect(savePathFromInput('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(savePathFromInput('docs/')).toEqual({ ok: false, reason: 'folder' })
    expect(savePathFromInput('../secrets.txt')).toEqual({ ok: false, reason: 'outside' })
    expect(savePathFromInput('/etc/passwd')).toEqual({ ok: false, reason: 'outside' })
    expect(savePathFromInput('C:\\temp\\a.txt')).toEqual({ ok: false, reason: 'outside' })
  })
})

describe('a path from the system Save dialog', () => {
  test('inside the project folder, relative to it', () => {
    expect(relativeToRoot('C:\\work\\app\\docs\\notes.md', 'C:\\work\\app')).toBe('docs/notes.md')
    expect(relativeToRoot('c:/Work/App/notes.md', 'C:\\work\\app\\')).toBe('notes.md')
    expect(relativeToRoot('/home/me/app/a.ts', '/home/me/app')).toBe('a.ts')
  })

  test('outside it, or a sibling folder sharing its prefix, is none', () => {
    expect(relativeToRoot('C:\\work\\other\\a.txt', 'C:\\work\\app')).toBeNull()
    expect(relativeToRoot('C:\\work\\app-2\\a.txt', 'C:\\work\\app')).toBeNull()
    expect(relativeToRoot('/home/me/App/a.ts', '/home/me/app')).toBeNull()
    expect(relativeToRoot('C:\\work\\app', 'C:\\work\\app')).toBeNull()
  })
})

describe('the kept text', () => {
  test('is known at once and written to storage', () => {
    const store = memoryStore()
    setUntitledText('t1', 'hello', store, 0)
    expect(untitledText('t1', store)).toBe('hello')
    expect(store.data.get('zomfy.untitled.t1')).toBe('hello')
  })

  test('comes back from storage after a restart', () => {
    const store = memoryStore()
    store.data.set('zomfy.untitled.t2', 'kept')
    expect(untitledText('t2', store)).toBe('kept')
  })

  test('empty or very long text is not kept', () => {
    const store = memoryStore()
    setUntitledText('t3', 'x', store, 0)
    setUntitledText('t3', '', store, 0)
    expect(store.data.has('zomfy.untitled.t3')).toBe(false)
    setUntitledText('t4', 'y'.repeat(KEPT_TEXT_LIMIT + 1), store, 0)
    expect(store.data.has('zomfy.untitled.t4')).toBe(false)
    expect(untitledText('t4', store).length).toBe(KEPT_TEXT_LIMIT + 1)
  })

  test('forgotten once saved or discarded', () => {
    const store = memoryStore()
    setUntitledText('t5', 'bye', store, 0)
    forgetUntitledText('t5', store)
    expect(untitledText('t5', store)).toBe('')
    expect(store.data.size).toBe(0)
  })
})

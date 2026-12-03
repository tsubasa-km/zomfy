// The smallest browser the desktop's stores need to load under bun: a window with a location, an
// in-memory localStorage and a frame clock the tests drive. Import it before any src module.
const storage = new Map<string, string>()
const localStorageStub = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, String(v)),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
  key: (i: number) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size
  }
}
const g = globalThis as Record<string, unknown>
const listeners = new Map<string, Set<(e: unknown) => void>>()
const win: Record<string, unknown> = {
  location: { search: '', href: 'http://localhost/', origin: 'http://localhost', pathname: '/', hash: '' },
  localStorage: localStorageStub,
  addEventListener: (type: string, fn: (e: unknown) => void) => {
    const set = listeners.get(type) ?? new Set()
    set.add(fn)
    listeners.set(type, set)
  },
  removeEventListener: (type: string, fn: (e: unknown) => void) => void listeners.get(type)?.delete(fn),
  dispatchEvent: () => true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  navigator: { platform: 'Win32', userAgent: 'bun', language: 'en' }
}
g.window = Object.assign(globalThis, win)
g.localStorage = localStorageStub
g.requestAnimationFrame ??= (callback: (time: number) => void) => setTimeout(() => callback(performance.now()), 16)
g.cancelAnimationFrame ??= (id: ReturnType<typeof setTimeout>) => clearTimeout(id)

// The one place the desktop touches localStorage (docs/refactor/to-be/design.md, section 4; rule R9):
// values are read and written as JSON by key. A key that is missing or unreadable reads as `fallback`;
// a write that fails (storage full or unavailable) is dropped, and the value starts fresh next time.

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be unavailable; see above.
  }
}

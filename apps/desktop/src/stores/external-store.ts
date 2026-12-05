import { useRef, useSyncExternalStore } from 'react'

export interface ExternalStore<T> {
  get(): T
  set(next: T): void
  update(change: (current: T) => T): void
  subscribe(listener: () => void): () => void
  /**
   * Re-renders only when the selected value changes: by Object.is, or by `equal` when given (for a
   * selector that builds a new array or object each time, pass `shallowEqual`).
   */
  use<S>(select: (state: T) => S, equal?: (a: S, b: S) => boolean): S
  /**
   * Runs `apply` now; its changes (and any others) reach the listeners once, about a frame (16 ms)
   * later, as session-store's batchUntilFrame does: for many small writes, like streamed chunks.
   */
  batchUntilFrame(apply: () => void): void
}

/** Same keys (or length) and Object.is-equal values: for selectors that return new arrays or objects. */
export function shallowEqual<S>(a: S, b: S): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => Object.is(item, b[i]))
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  const recordB = b as Record<string, unknown>
  return keysA.length === keysB.length && keysA.every((key) => Object.hasOwn(recordB, key) && Object.is((a as Record<string, unknown>)[key], recordB[key]))
}

/** The previous selection when `equal` says nothing changed, else the new one (and remember it). */
export function keepIfEqual<S>(last: { current: { value: S } | null }, next: S, equal: ((a: S, b: S) => boolean) | undefined): S {
  const previous = last.current
  if (equal && previous && equal(previous.value, next)) return previous.value
  last.current = { value: next }
  return next
}

/** A minimal store for React's useSyncExternalStore, like session-store's but reusable. */
export function createExternalStore<T>(initial: T, onChange?: (state: T) => void): ExternalStore<T> {
  let state = initial
  const listeners = new Set<() => void>()
  /** A frame batch is open (batchUntilFrame): listeners hear of changes when it closes. */
  let frame: ReturnType<typeof setTimeout> | null = null
  let held = false
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const store: ExternalStore<T> = {
    get: () => state,
    set(next) {
      if (Object.is(next, state)) return
      state = next
      onChange?.(state)
      if (frame !== null) held = true
      else notify()
    },
    batchUntilFrame(apply) {
      if (frame === null) {
        frame = setTimeout(() => {
          frame = null
          if (!held) return
          held = false
          notify()
        }, 16)
      }
      apply()
    },
    update: (change) => store.set(change(state)),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    use: function useSelection<S>(select: (state: T) => S, equal?: (a: S, b: S) => boolean): S {
      const last = useRef<{ value: S } | null>(null)
      return useSyncExternalStore(store.subscribe, () => keepIfEqual(last, select(state), equal))
    }
  }
  return store
}

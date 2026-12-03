import * as React from 'react'

// Helpers for the desktop baseline's snapshots: ids the window makes up itself (crypto.randomUUID)
// become `<uuid:N>` by first appearance, so a snapshot holds only what the code decides.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

export function normalise<T>(value: T): unknown {
  const seen = new Map<string, string>()
  const text = (JSON.stringify(value, (_key, v: unknown) => (v === undefined ? '<undefined>' : v)) ?? 'null').replace(/ws:\/\/127\.0\.0\.1:\d+/g, 'ws://<fake-daemon>')
  return JSON.parse(
    text.replace(UUID, (id) => {
      const key = id.toLowerCase()
      if (!seen.has(key)) seen.set(key, `<uuid:${seen.size + 1}>`)
      return seen.get(key)!
    })
  )
}

/**
 * Runs a hook outside React, for stores that can only be read through one (`store.use`): a stand-in
 * dispatcher answers useSyncExternalStore with the store's current snapshot and skips effects.
 */
export function readHook<T>(hook: () => T): T {
  const internals = (React as unknown as Record<string, { H: unknown }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE!
  const before = internals.H
  const noop = () => undefined
  internals.H = {
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
    useEffect: noop,
    useLayoutEffect: noop,
    useInsertionEffect: noop,
    useRef: (initial: unknown) => ({ current: initial }),
    useMemo: (make: () => unknown) => make(),
    useCallback: (fn: unknown) => fn,
    useState: (initial: unknown) => [typeof initial === 'function' ? (initial as () => unknown)() : initial, noop],
    useContext: (context: { _currentValue: unknown }) => context._currentValue,
    useDebugValue: noop
  }
  try {
    return hook()
  } finally {
    internals.H = before
  }
}

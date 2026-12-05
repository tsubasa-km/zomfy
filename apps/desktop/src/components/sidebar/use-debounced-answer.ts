import { useEffect, useState } from 'react'


/** Runs `ask` 300 ms after `key` stops changing; `undefined` while waiting, null when it failed. */
export function useDebounced<T>(key: string | null, ask: () => Promise<T>): T | null | undefined {
  const [result, setResult] = useState<{ key: string; value: T | null } | null>(null)
  useEffect(() => {
    if (key === null) return
    let live = true
    const timer = setTimeout(() => {
      void ask().then(
        (value) => live && setResult({ key, value }),
        () => live && setResult({ key, value: null })
      )
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `ask` is rebuilt every render; `key` says when it asks something new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return key !== null && result?.key === key ? result.value : undefined
}

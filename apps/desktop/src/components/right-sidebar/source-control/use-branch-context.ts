import { useCallback, useEffect, useRef, useState } from 'react'
import { HARNESS_METHODS, type GitBranchCompareResult, type GitStatusResult } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { GitHistoryState } from './GitHistoryPanel'

const baseRefKey = (folderId: string) => `zomfy:source-control-base-ref:${folderId}`

function readStoredBaseRef(folderId: string): string | null {
  try {
    return localStorage.getItem(baseRefKey(folderId))
  } catch {
    return null
  }
}

/**
 * Compare-with-base and the commit graph for one workspace. Both reload when HEAD, the upstream
 * or the base ref move (Orca refreshes them off the same status signals).
 */
export function useBranchContext(folderId: string, status: GitStatusResult | null, repo = '') {
  // Each repository keeps its own base: a repository below the workspace has other branches.
  const storeKey = repo ? `${folderId}:${repo}` : folderId
  const [baseRef, setBaseRefState] = useState<string | null>(() => readStoredBaseRef(storeKey))
  const [compare, setCompare] = useState<{ loading: boolean; result: GitBranchCompareResult | null }>({ loading: true, result: null })
  const [history, setHistory] = useState<GitHistoryState>({ status: 'loading' })
  const requestSeq = useRef(0)

  const setBaseRef = useCallback(
    (ref: string | null) => {
      try {
        if (ref) localStorage.setItem(baseRefKey(storeKey), ref)
        else localStorage.removeItem(baseRefKey(storeKey))
      } catch {
        // Storage can be unavailable; the choice then lasts for this session only.
      }
      setBaseRefState(ref)
    },
    [storeKey]
  )

  const refresh = useCallback(() => {
    const seq = ++requestSeq.current
    setCompare((prev) => ({ loading: true, result: prev.result }))
    setHistory((prev) => ({ status: 'loading', result: prev.result }))
    void harnessRequest(HARNESS_METHODS.gitBranchCompare, { folderId, repo, baseRef })
      .then((result) => {
        if (seq !== requestSeq.current) return
        setCompare({ loading: false, result })
        return harnessRequest(HARNESS_METHODS.gitHistory, { folderId, repo, baseRef: result.summary.baseRef })
      })
      .then(
        (result) => {
          if (seq === requestSeq.current && result) setHistory({ status: 'ready', result })
        },
        (error: unknown) => {
          if (seq !== requestSeq.current) return
          const message = error instanceof Error ? error.message : String(error)
          setCompare((prev) => ({ loading: false, result: prev.result }))
          setHistory((prev) => ({ status: 'error', result: prev.result, error: message }))
        }
      )
  }, [folderId, repo, baseRef])

  const isRepo = status?.isRepo ?? false
  const signal = `${status?.head ?? ''}|${status?.branch ?? ''}|${status?.upstream?.upstreamName ?? ''}|${status?.upstream?.ahead ?? ''}|${status?.upstream?.behind ?? ''}`
  useEffect(() => {
    if (isRepo) refresh()
  }, [isRepo, signal, refresh])

  return { baseRef, setBaseRef, compare, history, refresh }
}

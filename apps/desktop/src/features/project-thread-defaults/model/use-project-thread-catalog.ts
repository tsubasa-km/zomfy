import { useEffect, useState } from 'react'
import type { ProjectThreadAgent, ProjectThreadCatalog } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'
import { loadProjectThreadCatalog } from '../api/catalog'

export interface ThreadCatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  value: ProjectThreadCatalog | null
  retry: () => void
}

export function useProjectThreadCatalog(hostId: HostAddress, projectId: string | null, agent: ProjectThreadAgent | null, model: string | null): ThreadCatalogState {
  const [retryCount, setRetryCount] = useState(0)
  const scope = JSON.stringify([hostId, projectId, agent])
  const key = JSON.stringify([scope, model, retryCount])
  const [result, setResult] = useState<{ scope: string; key: string; value: ProjectThreadCatalog | null; failed?: boolean }>()
  useEffect(() => {
    if (!projectId || !agent) return
    let current = true
    void loadProjectThreadCatalog(hostId, projectId, agent, model).then(
      (value) => { if (current) setResult({ scope, key, value }) },
      () => { if (current) setResult((old) => ({ scope, key, value: old?.scope === scope ? old.value : null, failed: true })) }
    )
    return () => { current = false }
  }, [hostId, projectId, agent, model, scope, key])
  const matching = result?.scope === scope ? result : undefined
  const status = !projectId || !agent ? 'idle' : matching?.key !== key ? 'loading' : matching.failed ? 'error' : 'ready'
  return { status, value: matching?.value ?? null, retry: () => setRetryCount((count) => count + 1) }
}

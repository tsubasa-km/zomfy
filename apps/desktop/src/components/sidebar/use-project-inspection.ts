import { useCallback, useEffect, useState } from 'react'
import type { FolderInspection } from '@zomfy/protocol'
import { inspectHostFolder } from '@/features/add-project'
import type { HostedProject } from '@/session-store'

/** What the project's folder holds now (its remote, nested repositories); undefined until its host answers. */
export function useProjectInspection(project: HostedProject | null): { inspection: FolderInspection | undefined; reload: () => void } {
  const [found, setFound] = useState<{ project: HostedProject; value: FolderInspection } | null>(null)
  const reload = useCallback(() => {
    if (project) void inspectHostFolder(project.hostId, project.path).then((value) => setFound({ project, value }), () => undefined)
  }, [project])
  useEffect(reload, [reload])
  return { inspection: found && found.project === project ? found.value : undefined, reload }
}

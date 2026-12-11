import { useEffect, useMemo } from 'react'
import { entryHolding, type ProjectRef } from '@/features/projects'
import { useStore } from '@/session-store'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { iconSources } from './icon-sources'
import { askForIcons } from './load-icons'
import { useFirstIcon } from './project-icon-store'

/** The project's icon as a data: URL, for an `<img>` only; null while unknown, and for the initials. */
export function useProjectIcon(project: ProjectRef | null): string | null {
  const catalog = useProjectCatalog()
  // A string, so the mark redraws only when what its icon comes from changes.
  const key = useStore((s) =>
    project
      ? iconSources(entryHolding(project, catalog).locations, ({ hostId, projectId }) => {
          const host = s.hosts[hostId]
          return host?.connection.kind === 'connected' ? host.harness?.projects.find((p) => p.id === projectId) : undefined
        }).join('\n')
      : ''
  )
  const sources = useMemo(() => (key ? key.split('\n') : []), [key])
  useEffect(() => {
    if (sources.length === 0) return
    const ask = () => askForIcons(sources)
    ask()
    window.addEventListener('focus', ask)
    return () => window.removeEventListener('focus', ask)
  }, [sources])
  return useFirstIcon(sources)
}

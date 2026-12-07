import type { Project, ProjectLocation } from '@zomfy/protocol'

// Which hosts' daemons give a project its icon (docs/specs/project-icons.md). A source names a project on a
// host with what its icon depends on (its folder, the person's choice), so a change asks again.

/** `projectAt`: the host project at a location, undefined while its host is away. Hosts in the project's order. */
export function iconSources(locations: readonly ProjectLocation[], projectAt: (location: ProjectLocation) => Project | undefined): string[] {
  const here = locations.flatMap((location) => {
    const project = projectAt(location)
    return project ? [{ location, project }] : []
  })
  const chosen = here.find(({ project }) => project.icon)
  if (chosen?.project.icon?.kind === 'initials') return []
  return (chosen ? [chosen] : here).map(({ location, project }) => JSON.stringify([location.hostId, location.projectId, project.path, project.icon?.kind === 'file' ? project.icon.path : null]))
}

export function locationOfSource(source: string): ProjectLocation {
  const [hostId, projectId] = JSON.parse(source) as [string, string]
  return { hostId, projectId }
}

import type { CatalogProject, ProjectLocation } from '@zomfy/protocol'
import { entryHolding } from './catalog'

/**
 * How the window names a project (docs/specs/project-panes.md, "Project"; plan I1): one of its locations,
 * a host project on a host. Where No project is possible the value is `ProjectRef | null`. The catalog
 * project is found from the location when it is needed, never stored: catalog ids change when locations
 * are placed in or detached from a project, a location does not, so a ref saved with a layout or stated
 * by a thread keeps naming the same project.
 */
export type ProjectRef = Readonly<ProjectLocation>

/** The host project `ref` names, among `projects` as their hosts list them; undefined for none or one not listed. */
export function listedProject<P extends { id: string; hostId: string }>(ref: ProjectRef | null, projects: readonly P[]): P | undefined {
  return ref ? projects.find((p) => p.id === ref.projectId && p.hostId === ref.hostId) : undefined
}

/** Whether two refs name the same project (the same catalog project); two No projects are the same. */
export function sameProject(a: ProjectRef | null, b: ProjectRef | null, catalog: readonly CatalogProject[]): boolean {
  if (a === null || b === null) return a === b
  return entryHolding(a, catalog).id === entryHolding(b, catalog).id
}

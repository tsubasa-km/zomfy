import { locationKey, type CatalogProject, type ProjectLocation } from '@zomfy/protocol'

// The project catalog's lookups (docs/specs/projects-across-hosts.md): which catalog project a host
// project is a location of. Pure, over a catalog given; the catalog itself is kept in
// stores/project-catalog-store.

/** Whether two locations are the same host project. */
export function sameLocation(a: ProjectLocation, b: ProjectLocation): boolean {
  return a.hostId === b.hostId && a.projectId === b.projectId
}

/** The catalog project holding `location`; one of its own until the catalog has heard of it. */
export function entryHolding(location: ProjectLocation, catalog: readonly CatalogProject[]): CatalogProject {
  return catalog.find((p) => p.locations.some((l) => sameLocation(l, location))) ?? { id: locationKey(location), locations: [location] }
}

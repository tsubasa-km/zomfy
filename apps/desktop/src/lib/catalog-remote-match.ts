import { locationKey, type CatalogProject, type HostingRemoteInfo, type ProjectLocation } from '@zomfy/protocol'

// When two host projects are the same project because they share a remote
// (docs/specs/projects-across-hosts.md, "When two host projects are the same project").

/** One remote however it was written: provider, host and repository path, without case. */
export function remoteKey(remote: HostingRemoteInfo): string {
  return `${remote.provider}:${remote.host}/${remote.repo}`.toLowerCase()
}

export interface RemoteJoin {
  /** A location of the project to join. */
  to: ProjectLocation
  location: ProjectLocation
}

/**
 * The host projects to place into another project because they share its remote: each one the
 * catalog holds alone and this computer has not looked at yet (`seen`) joins a project with the
 * same remote and no location on its own host: the first before it in `order`, else the first after
 * it that was looked at already (one that is not will join this one in turn). Locations in `order`
 * are listed host by host, so the first host keeps the main location.
 */
export function remoteJoins(
  catalog: CatalogProject[],
  order: ProjectLocation[],
  remotes: ReadonlyMap<string, string>,
  seen: ReadonlySet<string>
): RemoteJoin[] {
  // The entries as they will be once the joins planned so far are made.
  const entryOf = new Map<string, ProjectLocation[]>()
  for (const entry of catalog) {
    const locations = [...entry.locations]
    for (const location of locations) entryOf.set(locationKey(location), locations)
  }
  const entryFor = (location: ProjectLocation) => {
    const key = locationKey(location)
    let entry = entryOf.get(key)
    if (!entry) entryOf.set(key, (entry = [location]))
    return entry
  }
  const joins: RemoteJoin[] = []
  order.forEach((location, index) => {
    const key = locationKey(location)
    const remote = remotes.get(key)
    if (!remote || seen.has(key) || entryFor(location).length > 1) return
    const fits = (other: ProjectLocation) =>
      remotes.get(locationKey(other)) === remote && !entryFor(other).some((l) => l.hostId === location.hostId)
    const target =
      order.slice(0, index).find(fits) ?? order.slice(index + 1).find((other) => seen.has(locationKey(other)) && fits(other))
    if (!target) return
    const into = entryFor(target)
    into.push(location)
    entryOf.set(key, into)
    joins.push({ to: target, location })
  })
  return joins
}

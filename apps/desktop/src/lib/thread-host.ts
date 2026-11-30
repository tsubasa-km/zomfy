// Where a new thread runs (docs/specs/projects-across-hosts.md): a project is set up on one or more
// hosts, and the New thread screen picks the host beside it. Pure, so tests can run it.

export interface HostedLocation {
  hostId: string
}

/** The project's location on `hostId`, null when it is not set up there. */
export function locationOn<T extends HostedLocation>(locations: readonly T[], hostId: string): T | null {
  return locations.find((l) => l.hostId === hostId) ?? null
}

/**
 * The location a project picked on the New thread screen starts on: the one on the host already
 * chosen, else the one on the Default host, else its main location (the first).
 */
export function locationForPick<T extends HostedLocation>(locations: readonly T[], chosenHost: string | null, defaultHost: string): T | null {
  return (chosenHost ? locationOn(locations, chosenHost) : null) ?? locationOn(locations, defaultHost) ?? locations[0] ?? null
}

export type HostPick<T> = { kind: 'ready'; location: T } | { kind: 'setup'; hostId: string } | { kind: 'host'; hostId: string }

/**
 * What picking host `hostId` does: with no project, the thread starts on that host; with a project
 * set up there, its location there is picked; else the project is first set up there.
 */
export function pickHost<T extends HostedLocation>(locations: readonly T[] | null, hostId: string): HostPick<T> {
  if (!locations) return { kind: 'host', hostId }
  const location = locationOn(locations, hostId)
  return location ? { kind: 'ready', location } : { kind: 'setup', hostId }
}

/** The URL a project's remote is cloned from on another host: https, which the per-project account's credentials serve. */
export function cloneUrlOf(remote: { host: string; repo: string } | null | undefined): string {
  return remote ? `https://${remote.host}/${remote.repo}.git` : ''
}

import { HARNESS_METHODS, locationKey, type CatalogProject, type HostReport, type ProjectLocation } from '@zomfy/protocol'
import { entryHolding, sameLocation } from '@/features/projects'
import { harnessRequest } from '@/daemon-connection'
import { getState, subscribeStore, useStore } from '@/session-store'
import { catalogByAddress, duplicateHosts, hostIdOf, hostIdsKey, locationById } from '@/daemon/host-ids'
import { type HostAddress, LOCAL_HOST } from '@/daemon/hosts'
import { setProjectNameLookup } from '@/components/sidebar/folder-visibility'
import { remoteJoins, remoteKey } from '@/lib/catalog-remote-match'
import { createExternalStore } from './external-store'

// The project catalog (protocol project-catalog.ts), kept on this computer's daemon: which host
// projects are one project. Each host's project list is reported to it as the host's state changes.
// The daemon names hosts by id; the desktop reads the catalog by address, and writes back by id
// (docs/specs/shared-host-identity.md, decision 1).

/** The catalog as the daemon sends it: locations by host id. */
const store = createExternalStore<CatalogProject[]>([])

export function setProjectCatalog(catalog: CatalogProject[]): void {
  store.set(catalog)
  pinSharedNames()
}

/** The last catalog read by address, kept while neither the catalog nor any host's id changes. */
let byAddress: { sent: CatalogProject[]; ids: string; catalog: CatalogProject[] } | null = null

/** The catalog with every location by address, as the rest of the desktop reads it. */
export function getProjectCatalog(): CatalogProject[] {
  const sent = store.get()
  const { hosts } = getState()
  const ids = hostIdsKey(hosts)
  if (byAddress?.sent !== sent || byAddress.ids !== ids) byAddress = { sent, ids, catalog: catalogByAddress(sent, hosts) }
  return byAddress.catalog
}

export function useProjectCatalog(): CatalogProject[] {
  store.use((catalog) => catalog)
  useStore((s) => hostIdsKey(s.hosts))
  return getProjectCatalog()
}

/** The entry holding `location`; one of its own until the catalog has heard of it. */
export function catalogEntryOf(location: ProjectLocation, catalog: CatalogProject[] = getProjectCatalog()): CatalogProject {
  return entryHolding(location, catalog)
}

const hostProject = (location: ProjectLocation) =>
  getState().hosts[location.hostId]?.harness?.projects.find((p) => p.id === location.projectId)

/**
 * Where the project `location` belongs to keeps its workflows and runs its lead agent: its main
 * location, unless that host is gone from this window (removed), when the first one still here.
 */
export function mainLocationOf(location: ProjectLocation): ProjectLocation {
  const { locations } = catalogEntryOf(location)
  const { hosts } = getState()
  return locations.find((l) => hosts[l.hostId]) ?? location
}

/**
 * The name the project holding `location` goes by when it is not `location`'s own: the name the
 * catalog keeps for it. A project on one host goes by that host's name for it, which every
 * computer connecting to the host sees; a project on several hosts gets its name kept here.
 */
export function catalogNameOf(location: ProjectLocation, catalog: CatalogProject[] = getProjectCatalog()): string | null {
  const entry = catalog.find((p) => p.locations.some((l) => sameLocation(l, location)))
  if (!entry) return null
  if (entry.name) return entry.name
  // Not pinned yet (pinSharedNames waits for the main host): its main location's name, when known.
  const main = entry.locations[0]
  if (!main || sameLocation(main, location)) return null
  const project = hostProject(main)
  return project ? (project.displayName ?? project.name) : null
}

/** Projects already given a name here, so one that fails is not asked again and again. */
const pinned = new Set<string>()

/**
 * A project on several hosts keeps one name, so it does not change with which host has connected:
 * the first time its main location's name is known, that becomes the catalog's name for it.
 */
function pinSharedNames(): void {
  for (const entry of getProjectCatalog()) {
    if (entry.name || entry.locations.length < 2 || pinned.has(entry.id)) continue
    const main = hostProject(entry.locations[0]!)
    if (!main) continue
    pinned.add(entry.id)
    void harnessRequest(HARNESS_METHODS.projectCatalogRename, { id: entry.id, name: main.displayName ?? main.name }, LOCAL_HOST)
      .then((catalog) => store.set(catalog))
      .catch((error) => console.warn('Could not name a project in the catalog', error))
  }
}

setProjectNameLookup((hostId, projectId) => catalogNameOf({ hostId, projectId }))

/** Names the project holding `location`; null goes back to its main location's name. */
export async function renameProject(location: ProjectLocation, name: string | null): Promise<void> {
  const entry = catalogEntryOf(location)
  if (!getProjectCatalog().some((p) => p.id === entry.id)) await syncHost(location.hostId as HostAddress, true)
  setProjectCatalog(await harnessRequest(HARNESS_METHODS.projectCatalogRename, { id: catalogEntryOf(location).id, name }, LOCAL_HOST))
}

/** Moves `location` into the project `to` belongs to. */
export async function placeInProject(to: ProjectLocation, location: ProjectLocation): Promise<void> {
  if (sameLocation(to, location)) return
  const entry = catalogEntryOf(to)
  // A project the catalog has not heard of yet joins it first, so there is an entry to place into.
  if (!getProjectCatalog().some((p) => p.id === entry.id)) await syncHost(to.hostId as HostAddress, true)
  const placed = { to: catalogEntryOf(to).id, location: locationById(location, getState().hosts) }
  setProjectCatalog(await harnessRequest(HARNESS_METHODS.projectCatalogPlace, placed, LOCAL_HOST))
}

/** Takes a host project out of its project; it lists on its own again. */
export async function detachFromProject(location: ProjectLocation): Promise<void> {
  setProjectCatalog(await harnessRequest(HARNESS_METHODS.projectCatalogDetach, { location: locationById(location, getState().hosts) }, LOCAL_HOST))
}

/** The project list last reported per host, so an unchanged state sends nothing. */
const reported = new Map<HostAddress, string>()
/** What the host directory last heard of each host, so a sync reports a host once, and again when it changes. */
const directory = new Map<HostAddress, string>()

/**
 * Tells this computer's daemon's host directory about a host before its projects are synced by id
 * (docs/specs/shared-host-identity.md, change 2): its first report moves what the catalog and the
 * Inbox still keep under the host's address to its id.
 */
async function reportHost(report: HostReport): Promise<void> {
  const key = JSON.stringify(report)
  if (directory.get(report.address) === key) return
  directory.set(report.address, key)
  try {
    await harnessRequest(HARNESS_METHODS.hostsReport, report, LOCAL_HOST)
  } catch (error) {
    directory.delete(report.address)
    throw error
  }
}

async function syncHost(hostId: HostAddress, force = false): Promise<void> {
  const host = getState().hosts[hostId]
  const projectIds = host?.harness?.projects.map((p) => p.id)
  const id = hostIdOf(hostId, getState().hosts)
  if (!host || !projectIds || !id) return
  const key = projectIds.join('\n')
  if (!force && reported.get(hostId) === key) return
  reported.set(hostId, key)
  try {
    // First the directory, so the catalog's locations still under this address move to its id.
    await reportHost({ id, address: hostId, label: host.label, platform: host.harness?.host.platform ?? '' })
    setProjectCatalog(await harnessRequest(HARNESS_METHODS.projectCatalogSync, { hostId: id, projectIds }, LOCAL_HOST))
    void joinByRemote()
  } catch (error) {
    // This computer's daemon is not up yet or refused it: the next change to the host retries.
    reported.delete(hostId)
    console.warn(`Could not report ${hostId}'s projects to the catalog`, error)
  }
}

/** Each git host project's remote as `remoteKey`, null when it has none on GitHub or GitLab; read once a run. */
const remotes = new Map<string, string | null>()
const readingRemotes = new Set<string>()
/** Locations already looked at for a shared remote, so a detach stays (docs/specs/projects-across-hosts.md). */
const REMOTE_SEEN_KEY = 'zomfy.catalogRemoteMatched'
let joining = false
/** A pass asked for while one ran: run again after it, for what it could not see. */
let joinAgain = false

function remoteSeen(): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(REMOTE_SEEN_KEY) ?? '[]')
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

async function readRemote(location: ProjectLocation, path: string): Promise<void> {
  const key = locationKey(location)
  readingRemotes.add(key)
  try {
    const remote = await harnessRequest(HARNESS_METHODS.hostingRemoteOf, { path }, location.hostId as HostAddress)
    remotes.set(key, remote ? remoteKey(remote) : null)
  } catch {
    // A host that went away: asked again on the next change.
  } finally {
    readingRemotes.delete(key)
  }
}

/** Puts a repository cloned on several hosts by hand into one project, once per location. */
async function joinByRemote(): Promise<void> {
  const { hosts } = getState()
  if (hosts[LOCAL_HOST]?.connection.kind !== 'connected') return
  const connected = Object.values(hosts)
    .filter((h) => h.connection.kind === 'connected' && h.harness)
    .sort((a, b) => (a.id === LOCAL_HOST ? -1 : b.id === LOCAL_HOST ? 1 : a.label.localeCompare(b.label)))
  const gitProjects = connected.flatMap((h) =>
    (h.harness?.projects ?? []).filter((p) => p.kind === 'git').map((p) => ({ location: { hostId: h.id, projectId: p.id }, path: p.path }))
  )
  const unread = gitProjects.filter(({ location }) => !remotes.has(locationKey(location)) && !readingRemotes.has(locationKey(location)))
  if (unread.length > 0) await Promise.all(unread.map(({ location, path }) => readRemote(location, path)))
  if (joining) {
    joinAgain = true
    return
  }
  joining = true
  joinAgain = false
  try {
    // Only what the catalog has heard of can be placed, and is marked looked at.
    const listed = new Set(getProjectCatalog().flatMap((e) => e.locations.map(locationKey)))
    const order = gitProjects.map((p) => p.location).filter((l) => listed.has(locationKey(l)) && remotes.has(locationKey(l)))
    const known = new Map([...remotes].filter((pair): pair is [string, string] => pair[1] !== null))
    const seen = remoteSeen()
    for (const join of remoteJoins(getProjectCatalog(), order, known, seen)) await placeInProject(join.to, join.location)
    for (const location of order) seen.add(locationKey(location))
    localStorage.setItem(REMOTE_SEEN_KEY, JSON.stringify([...seen]))
  } catch (error) {
    console.warn('Could not put projects that share a remote together', error)
  } finally {
    joining = false
  }
  if (joinAgain) void joinByRemote()
}

let seenHosts: unknown = null

function syncConnectedHosts(): void {
  const { hosts } = getState()
  // Most store changes are chats streaming; only a change to the hosts can change their projects.
  if (hosts === seenHosts) return
  seenHosts = hosts
  // A main host that connected late may now give a shared project its name.
  pinSharedNames()
  if (hosts[LOCAL_HOST]?.connection.kind !== 'connected') return
  // A host reporting another's id (a copied home) would sync over that host's projects: never synced.
  const duplicates = duplicateHosts(Object.values(hosts))
  for (const host of Object.values(hosts)) {
    if (host.connection.kind === 'connected' && host.harness && !duplicates.has(host.id)) void syncHost(host.id)
  }
}

let subscribed = false

/** Once this computer's daemon is up: loads the catalog and reports every host's projects as they change. */
export async function startProjectCatalog(): Promise<void> {
  reported.clear()
  directory.clear()
  seenHosts = null
  try {
    setProjectCatalog(await harnessRequest(HARNESS_METHODS.projectCatalogList, {}, LOCAL_HOST))
  } catch {
    return
  }
  if (!subscribed) subscribeStore(syncConnectedHosts)
  subscribed = true
  syncConnectedHosts()
}

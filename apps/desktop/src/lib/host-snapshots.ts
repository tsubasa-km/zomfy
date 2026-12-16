import type { HarnessState, SessionInfo } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'
import { WINDOW_ROLE } from './window-role'

// Each host's last listing (projects, workspaces and chats), so a window starts with the sidebar,
// tabs and threads it had when it closed, while the hosts are still connecting, and a WSL or SSH
// host out of reach keeps showing what it had, instead of the screen building up as hosts answer.

// v2: host states from before the folder record was renamed (R1a) are not restored; a host sends its state again on connect.
const KEY = 'zomfy.host-snapshots.v2'
// v3: lists from before threads stated their project (C1) or named their folder folderId (R1b) are not restored;
// a host sends its list again on connect.
const SESSIONS_KEY = 'zomfy.session-snapshots.v3'

function read<T>(key: string): Record<HostAddress, T> {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}')
  } catch {
    return {}
  }
}

let snapshots = read<HarnessState>(KEY)
let sessionSnapshots = read<SessionInfo[]>(SESSIONS_KEY)

function persist(key: string, value: unknown): void {
  // Only the main window writes, as with the saved layout.
  if (WINDOW_ROLE !== 'main') return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be unavailable; offline hosts then show nothing until they connect.
  }
}

export function hostSnapshot(hostId: HostAddress): HarnessState | null {
  return snapshots[hostId] ?? null
}

export function saveHostSnapshot(hostId: HostAddress, harness: HarnessState): void {
  snapshots = { ...snapshots, [hostId]: harness }
  persist(KEY, snapshots)
}

/** The chats a host listed last, as it sent them. */
export function sessionsSnapshot(hostId: HostAddress): SessionInfo[] {
  return sessionSnapshots[hostId] ?? []
}

let sessionsTimer: ReturnType<typeof setTimeout> | null = null

/** Chats change often while agents work; the copy is written at most once a second. */
export function saveSessionsSnapshot(hostId: HostAddress, list: SessionInfo[]): void {
  sessionSnapshots = { ...sessionSnapshots, [hostId]: list }
  if (sessionsTimer !== null) return
  sessionsTimer = setTimeout(() => {
    sessionsTimer = null
    persist(SESSIONS_KEY, sessionSnapshots)
  }, 1000)
}

/** The person removed the host; its projects should not linger. */
export function forgetHostSnapshot(hostId: HostAddress): void {
  const { [hostId]: _, ...rest } = snapshots
  snapshots = rest
  persist(KEY, snapshots)
  const { [hostId]: _sessions, ...otherSessions } = sessionSnapshots
  sessionSnapshots = otherSessions
  persist(SESSIONS_KEY, sessionSnapshots)
}

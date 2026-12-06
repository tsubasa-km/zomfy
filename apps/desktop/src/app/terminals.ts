// A host's terminals reaching the window (plan leaf P1a, moved out of session-store so it imports no layout
// store): a terminal opened for a pull-down drawer is marked as the drawer's in the tab layout before
// session-store lists it, so it never shows in the tab strip, whichever comes first: the host's broadcast or
// the create reply.

import type { TerminalInfo } from '@zomfy/protocol'
import { getState, storeTerminals } from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import { setTabMeta } from '@/stores/tab-layout-store'

/** Terminals being opened in the pull-down drawer, one token each, by workspace (workspace-tab-model). */
const drawerTerminalsDue = new Map<string, symbol[]>()

/** The next new terminal in `workspaceId` belongs to its drawer; the returned call withdraws that if none took it. */
export function expectDrawerTerminal(workspaceId: string): () => void {
  const token = Symbol('drawer terminal')
  drawerTerminalsDue.set(workspaceId, [...(drawerTerminalsDue.get(workspaceId) ?? []), token])
  return () => {
    const rest = (drawerTerminalsDue.get(workspaceId) ?? []).filter((t) => t !== token)
    if (rest.length > 0) drawerTerminalsDue.set(workspaceId, rest)
    else drawerTerminalsDue.delete(workspaceId)
  }
}

/** A host's terminals: the drawer's new ones marked first, then listed. */
export function setTerminals(hostId: HostId, terminals: TerminalInfo[]): void {
  const known = new Set(getState().terminals.map((t) => t.id))
  for (const terminal of terminals) {
    const [, ...rest] = drawerTerminalsDue.get(terminal.workspaceId) ?? []
    if (known.has(terminal.id) || !drawerTerminalsDue.has(terminal.workspaceId)) continue
    if (rest.length > 0) drawerTerminalsDue.set(terminal.workspaceId, rest)
    else drawerTerminalsDue.delete(terminal.workspaceId)
    setTabMeta(terminal.id, { drawer: true })
  }
  storeTerminals(hostId, terminals)
}

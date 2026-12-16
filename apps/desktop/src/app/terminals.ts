// A host's terminals reaching the window (plan leaf P1a, moved out of session-store so it imports no layout
// store): a terminal opened for a pull-down drawer is marked as the drawer's in the tab layout before
// session-store lists it, so it never shows in the tab strip, whichever comes first: the host's broadcast or
// the create reply.

import type { TerminalInfo } from '@zomfy/protocol'
import { getState, storeTerminals } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { setTabMeta } from '@/features/layout'

/** Terminals being opened in the pull-down drawer, one token each, by workspace (workspace-tab-model). */
const drawerTerminalsDue = new Map<string, symbol[]>()

/** The next new terminal in `workspaceId` belongs to its drawer; the returned call withdraws that if none took it. */
export function expectDrawerTerminal(folderId: string): () => void {
  const token = Symbol('drawer terminal')
  drawerTerminalsDue.set(folderId, [...(drawerTerminalsDue.get(folderId) ?? []), token])
  return () => {
    const rest = (drawerTerminalsDue.get(folderId) ?? []).filter((t) => t !== token)
    if (rest.length > 0) drawerTerminalsDue.set(folderId, rest)
    else drawerTerminalsDue.delete(folderId)
  }
}

/** A host's terminals: the drawer's new ones marked first, then listed. */
export function setTerminals(hostId: HostAddress, terminals: TerminalInfo[]): void {
  const known = new Set(getState().terminals.map((t) => t.id))
  for (const terminal of terminals) {
    const [, ...rest] = drawerTerminalsDue.get(terminal.folderId) ?? []
    if (known.has(terminal.id) || !drawerTerminalsDue.has(terminal.folderId)) continue
    if (rest.length > 0) drawerTerminalsDue.set(terminal.folderId, rest)
    else drawerTerminalsDue.delete(terminal.folderId)
    setTabMeta(terminal.id, { drawer: true })
  }
  storeTerminals(hostId, terminals)
}

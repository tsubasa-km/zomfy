import { useEffect } from 'react'
import { HARNESS_METHODS, type SshConnection, type SshConnectionInput, type SshConnectionTag } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allFolders, getState, selectTerminal } from '@/session-store'
import { setTerminals } from '@/app/terminals'
import { type HostAddress, LOCAL_HOST } from '@/daemon/hosts'
import { createExternalStore } from '@/stores/external-store'
import { t } from '@/i18n/i18n'
import { placeForNew } from '@/lib/front-tab'

// Saved SSH connections, per host (each host's ssh logs in to its own list), and the dialog that
// manages them, which opens from the "+" menu and the command palette.

const lists = createExternalStore<Partial<Record<HostAddress, SshConnection[]>>>({})
const dialog = createExternalStore<{ open: boolean; folderId: string | null }>({ open: false, folderId: null })

export const useSshConnectionsDialog = () => dialog.use((d) => d)

/** Opens the list; its tabs open in `workspaceId` (else the workspace in front). */
export function openSshConnectionsDialog(folderId: string | null = null): void {
  dialog.set({ open: true, folderId: folderId ?? placeForNew() })
}

export function closeSshConnectionsDialog(): void {
  dialog.update((d) => ({ ...d, open: false }))
}

export function folderHost(folderId: string | null): HostAddress {
  return (folderId && allFolders(getState()).find((w) => w.id === folderId)?.hostId) || LOCAL_HOST
}

export async function loadSshConnections(hostId: HostAddress): Promise<SshConnection[]> {
  const list = await harnessRequest(HARNESS_METHODS.sshConnectionsList, {}, hostId)
  lists.update((all) => ({ ...all, [hostId]: list }))
  return list
}

/** The host's connections, loaded on first use; null until they arrive. */
export function useSshConnections(hostId: HostAddress): SshConnection[] | null {
  const list = lists.use((all) => all[hostId] ?? null)
  useEffect(() => {
    if (!list) void loadSshConnections(hostId).catch(() => lists.update((all) => ({ ...all, [hostId]: [] })))
  }, [hostId, list])
  return list
}

export async function saveSshConnection(hostId: HostAddress, id: string | undefined, connection: SshConnectionInput): Promise<void> {
  const list = await harnessRequest(HARNESS_METHODS.sshConnectionSave, { ...(id ? { id } : {}), connection }, hostId)
  lists.update((all) => ({ ...all, [hostId]: list }))
}

export async function deleteSshConnection(hostId: HostAddress, id: string): Promise<void> {
  const list = await harnessRequest(HARNESS_METHODS.sshConnectionDelete, { id }, hostId)
  lists.update((all) => ({ ...all, [hostId]: list }))
}

/** Logs in to the connection in a new terminal tab of the workspace, in front. */
export async function openSshConnection(folderId: string, connectionId: string): Promise<string> {
  const hostId = folderHost(folderId)
  const info = await harnessRequest(HARNESS_METHODS.sshConnectionOpen, { id: connectionId, folderId, cols: 120, rows: 30 }, hostId)
  setTerminals(hostId, [...getState().terminals.filter((term) => term.hostId === hostId && term.id !== info.id), info])
  selectTerminal(info.id)
  return info.id
}

export function sshTagLabel(tag: SshConnectionTag): string {
  return { production: t('Production'), staging: t('Staging'), development: t('Development') }[tag]
}

/** user@host:port, as the list shows where a connection goes. */
export function sshDestination(connection: Pick<SshConnection, 'host' | 'user' | 'port'>): string {
  return `${connection.user ? `${connection.user}@` : ''}${connection.host}${connection.port ? `:${connection.port}` : ''}`
}

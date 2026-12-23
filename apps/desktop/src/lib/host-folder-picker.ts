import { isTauri } from '@tauri-apps/api/core'
import { open as openFolderPicker } from '@tauri-apps/plugin-dialog'
import { hostForPath } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'

// The native folder picker for a folder on a host (docs/specs/projects-by-name.md).

/** The native picker reaches this computer and its WSL distros only; other hosts take a typed path. */
export const canPickOn = (hostId: HostAddress): boolean => isTauri() && (hostId === 'local' || hostId.startsWith('wsl:'))

/** Opens the picker inside the distro's filesystem for a WSL host, at `near` when given. */
function pickerStart(hostId: HostAddress, near: string): string | undefined {
  if (!hostId.startsWith('wsl:')) return near && !near.startsWith('~') ? near : undefined
  if (!near.startsWith('/')) return undefined
  return `\\\\wsl.localhost\\${hostId.slice(4)}${near.replaceAll('/', '\\')}`
}

/** The folder picked and the host it is on, which may be another than `hostId`; null when cancelled. */
export async function pickHostFolder(hostId: HostAddress, title: string, near: string): Promise<{ hostId: HostAddress; path: string } | null> {
  const folder = await openFolderPicker({ directory: true, title, defaultPath: pickerStart(hostId, near) })
  return typeof folder === 'string' ? hostForPath(folder) : null
}

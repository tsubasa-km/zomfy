// The "+" menu's pinned items (docs/specs/new-tab-menu-and-pins.md): ids kept in order in the
// `newTabPins` setting, and where a new terminal opens by default. Pure, so tests can run it.

/** The pane's host's default shell (docs/specs/panes-as-workspaces.md, "Pins: any leaf"). */
export const DEFAULT_SHELL_PIN = 'shell:default'

/** Pins a window starts with: the default terminal. */
export const DEFAULT_NEW_TAB_PINS = [DEFAULT_SHELL_PIN]

/** A shell on a host, as a pin that lasts across restarts (the host id may hold a colon: `wsl:Ubuntu`). */
export function shellPin(hostId: string, shellId: string): string {
  return `shell:${encodeURIComponent(hostId)}:${shellId}`
}

/** The host and shell a `shell:` pin's key names, or 'default' for the pane's host's default shell. */
export function parseShellPin(key: string): { hostId: string; shellId: string } | 'default' {
  if (key === 'default') return 'default'
  const at = key.indexOf(':')
  return at === -1 ? 'default' : { hostId: decodeURIComponent(key.slice(0, at)), shellId: key.slice(at + 1) }
}

/** The pins saved before every leaf could be pinned: the generic `terminal` became the default terminal. */
export function migratePins(pins: readonly string[]): string[] {
  return [...new Set(pins.map((p) => (p === 'terminal' ? DEFAULT_SHELL_PIN : p)))]
}

/**
 * The pins of leaves that started an agent in a terminal (an agent's CLI, the CLI with a prompt,
 * Refresh Agents), dropped once when they went (docs/specs/agents-only-as-chats.md).
 */
export function dropTerminalAgentPins(pins: readonly string[]): string[] {
  return pins.filter((p) => p !== 'refresh-agents' && !p.startsWith('agent:') && !p.startsWith('prompt:'))
}

/** Leaves that are actions of their branch, pinned by their own id. */
const ACTION_PINS = new Set(['ssh-connections', 'terminal-dialog'])

/** Pins `id` at the end, or unpins it when already pinned. */
export function togglePin(pins: readonly string[], id: string): string[] {
  return pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id]
}

export function unpin(pins: readonly string[], id: string): string[] {
  return pins.filter((p) => p !== id)
}

export type PinKind = 'shell' | 'browser' | 'chat' | 'command' | 'repo-command' | 'workflow' | 'ssh' | 'action' | 'panel'

/** What kind of item a pin id names, and the part after its prefix (the agent, command, … id). */
export function parsePin(id: string): { kind: PinKind; key: string } {
  if (id === 'terminal') return { kind: 'shell', key: 'default' }
  if (id === 'browser') return { kind: 'browser', key: '' }
  if (ACTION_PINS.has(id)) return { kind: 'action', key: id }
  const at = id.indexOf(':')
  const prefix = at === -1 ? '' : id.slice(0, at)
  const key = at === -1 ? id : id.slice(at + 1)
  switch (prefix) {
    case 'shell':
    case 'chat':
    case 'command':
    case 'repo-command':
    case 'workflow':
    case 'ssh':
      return { kind: prefix, key }
    default:
      // Panels keep their own ids (`panel:explorer`, `plugin:…`).
      return { kind: 'panel', key: id }
  }
}

/**
 * Each pin with the leaf it runs in this pane, or null when its target is not there now (a quick
 * command of another project, a repository command the tools' folder's file lacks): shown greyed.
 */
export function resolvePins<T extends { pin: string | null }>(pins: readonly string[], leaves: readonly T[]): { pin: string; item: T | null }[] {
  const byPin = new Map(leaves.flatMap((item) => (item.pin ? [[item.pin, item] as const] : [])))
  return pins.map((pin) => ({ pin, item: byPin.get(pin) ?? null }))
}

export interface TerminalPlaceFolder {
  id: string
  hostId: string
  projectId: string | null
  isPrimary: boolean
  scratch?: boolean
}

/**
 * The folder a new terminal on `hostId` defaults to: the current workspace when it is on that host,
 * else the host's first project's main checkout, else any of its folders; null when it has none.
 */
export function defaultTerminalFolder(
  folders: readonly TerminalPlaceFolder[],
  hostId: string,
  currentFolderId: string | null
): string | null {
  const onHost = folders.filter((w) => w.hostId === hostId)
  const current = onHost.find((w) => w.id === currentFolderId)
  if (current) return current.id
  return (onHost.find((w) => w.isPrimary && w.projectId !== null) ?? onHost.find((w) => !w.scratch) ?? onHost[0])?.id ?? null
}

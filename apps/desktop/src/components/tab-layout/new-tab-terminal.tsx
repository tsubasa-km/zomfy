import { useMemo } from 'react'
import { FolderOpen, Server } from 'lucide-react'
import { toast } from 'sonner'
import { allFolders, useStore } from '@/session-store'
import { DEFAULT_SHELL_PIN, defaultTerminalFolder, shellPin } from '@/lib/new-tab-pins'
import { useAllHostSettings } from '@/stores/host-settings-store'
import { sortedHosts } from '@/components/settings/HostsPane'
import { openSshConnectionsDialog } from '@/lib/ssh-connections'
import { defaultShellFirst, type PickNode } from '@/lib/new-tab-pick'
import { HostIcon, ShellIcon } from '@/components/terminal/ShellIcon'
import { newTerminalTab } from './tab-model'
import { requestNewTerminal } from './NewTabDialogs'
import { useCommandItems, useFloatingHosts, useSshItems, type NewTabItem } from './new-tab-items'
import { LOCAL_HOST } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'

// The "+" quick pick's tree nodes and its Terminal branch (NewTabMenu.tsx,
// docs/specs/panes-as-workspaces.md), extracted from NewTabMenu.tsx unchanged.


/** A node of the tree: an item to run, or a branch with an icon of its own. */
export type Node = PickNode<NewTabItem> & { icon?: React.ReactNode }

export const leaf = (item: NewTabItem, id = item.id, label = item.label): Node => ({ id, label, entry: item })

const failedTerminal = (error: unknown) =>
  toast.error(t("Couldn't open a terminal"), { description: error instanceof Error ? error.message : String(error) })

/**
 * The Terminal branch (docs/specs/panes-as-workspaces.md): each connected host's shells, the default
 * first (a branch per host when there are several, the pane's host first), then the quick commands,
 * the SSH logins, `SSH connections…` and `Other folder…`. A shell opens in the pane's workspace when
 * it is on that host, else in the host's default folder. `defaultShell` is the pane's host's default.
 * In the floating panel each shell opens in its host's floating folder, this computer first, and there is
 * no `Other folder…` (docs/specs/floating-panel-without-project.md).
 */
export function useTerminalBranch(folderId: string | null): { branch: Node[]; defaultShell: Node | null } {
  const hosts = useStore((s) => s.hosts)
  const folders = useStore((s) => allFolders(s))
  const floatingHosts = useFloatingHosts(folderId)
  const floating = floatingHosts.length > 0
  const paneHost = floating ? LOCAL_HOST : (folders.find((w) => w.id === folderId)?.hostId ?? null)
  const connected = useMemo(() => {
    const list = sortedHosts(hosts).filter((h) => h.connection.kind === 'connected' && (!floating || floatingHosts.some((f) => f.id === h.id)))
    return paneHost ? [...list.filter((h) => h.id === paneHost), ...list.filter((h) => h.id !== paneHost)] : list
  }, [hosts, paneHost, floating, floatingHosts])
  const settings = useAllHostSettings(connected.map((h) => h.id))
  const commands = useCommandItems(folderId)
  const ssh = useSshItems(folderId)
  return useMemo(() => {
    const several = connected.length > 1
    let defaultShell: Node | null = null
    const hostNodes: Node[] = []
    for (const host of connected) {
      const folder = floating
        ? (floatingHosts.find((f) => f.id === host.id)?.folder ?? null)
        : host.id === paneHost && folderId
          ? folderId
          : defaultTerminalFolder(folders, host.id, folderId)
      if (!folder || host.shells.length === 0) continue
      const theDefault: boolean = !defaultShell && (host.id === paneHost || !paneHost)
      const shells: Node[] = defaultShellFirst(host.shells, settings[host.id]?.defaultShellId).map((shell, at): Node => {
        // The pane's host's default shell is the default terminal; every other row pins its own host and shell.
        const pin: string = theDefault && at === 0 ? DEFAULT_SHELL_PIN : shellPin(host.id, shell.id)
        return leaf(
          {
            pin,
            id: pin,
            scope: 'terminal',
            keywords: `terminal shell ${shell.label} ${host.label}`,
            icon: <ShellIcon shellId={shell.id} label={shell.label} />,
            label: several ? `${shell.label} · ${host.label}` : shell.label,
            run: () => void newTerminalTab(folder, shell.id).catch(failedTerminal)
          },
          pin,
          shell.label
        )
      })
      if (theDefault) defaultShell = shells[0]!
      if (several) hostNodes.push({ id: `host:${host.id}`, label: host.label, icon: <HostIcon hostId={host.id} platform={host.harness?.host.platform} />, children: shells })
      else hostNodes.push(...shells)
    }
    const rest: Node[] = [...commands, ...ssh].map((item) => leaf(item))
    if (folderId) {
      rest.push(
        leaf({
          pin: 'ssh-connections',
          id: 'ssh-connections',
          scope: 'terminal',
          keywords: 'ssh connections remote',
          icon: <Server className="size-4" />,
          label: t('SSH connections…'),
          run: () => openSshConnectionsDialog(folderId)
        })
      )
    }
    // A terminal in another folder is that folder's, and belongs in the main window.
    if (!floating) {
      rest.push(
        leaf({
          pin: 'terminal-dialog',
          id: 'terminal-dialog',
          scope: 'terminal',
          keywords: 'new terminal other folder host shell dialog',
          icon: <FolderOpen className="size-4" />,
          label: t('Other folder…'),
          run: () => requestNewTerminal(folderId)
        })
      )
    }
    return { branch: [...hostNodes, ...rest], defaultShell }
  }, [connected, settings, folders, paneHost, folderId, commands, ssh, floating, floatingHosts])
}

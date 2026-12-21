import { FolderGit2, PanelsTopLeft, PinOff, Server, SquareTerminal, Workflow as WorkflowIcon, FolderOpen, Globe } from 'lucide-react'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { ShellIcon } from '@/components/terminal/ShellIcon'
import { cn } from '@/lib/utils'
import { isFloating, useStore } from '@/session-store'
import { parsePin, parseShellPin } from '@/lib/new-tab-pins'
import { focusGroup } from './tab-group-commands'
import { usePinnedLeaves } from './NewTabMenu'
import { unpinNewTabItem, type NewTabItem } from './new-tab-items'
import { t } from '@/i18n/i18n'
import type { PaneValue } from './PaneContext'

// The "+" menu's pinned leaves as buttons beside it, in pin order (docs/specs/panes-as-workspaces.md,
// "Pins: any leaf"). Each runs its exact leaf for the pane's workspace; a pin whose target is not
// there now shows greyed with its kind's icon, and stays until unpinned.

/** `layoutKey` is the tab layout's workspace argument; `workspaceId` the pane's, null for none. */
type Props = { pane: PaneValue }

const SHELL_NAMES: Record<string, string> = { pwsh: 'PowerShell 7', powershell: 'Windows PowerShell', cmd: 'Command Prompt', 'git-bash': 'Git Bash' }

/** What a pin whose target is not there now looks like: its kind's icon and a name from its id. */
function missingPin(pin: string): { icon: React.ReactNode; name: string } {
  const { kind, key } = parsePin(pin)
  switch (kind) {
    case 'shell': {
      const shell = parseShellPin(key)
      if (shell === 'default') return { icon: <SquareTerminal />, name: t('New Terminal') }
      const name = `${SHELL_NAMES[shell.shellId] ?? shell.shellId} · ${shell.hostId}`
      return { icon: <ShellIcon shellId={shell.shellId} />, name }
    }
    case 'chat':
      return { icon: <TuiAgentIcon agent={key as Parameters<typeof TuiAgentIcon>[0]['agent']} size={14} />, name: key }
    case 'command':
      return { icon: <SquareTerminal />, name: t('Quick command') }
    case 'repo-command':
      return { icon: <FolderGit2 />, name: key }
    case 'workflow':
      return { icon: <WorkflowIcon />, name: t('Workflow') }
    case 'ssh':
      return { icon: <Server />, name: 'SSH' }
    case 'action':
      return {
        icon: key === 'terminal-dialog' ? <FolderOpen /> : <Server />,
        name: key === 'terminal-dialog' ? t('Other folder…') : t('SSH connections…')
      }
    case 'browser':
      return { icon: <Globe />, name: t('New Browser Tab') }
    case 'panel':
      return { icon: <PanelsTopLeft />, name: key.replace(/^(panel|plugin):/, '') }
  }
}

function PinnedButton({ layoutKey, groupId, pin, item }: { layoutKey: string; groupId: string; pin: string; item: NewTabItem | null }) {
  const off = !item || item.disabled === true
  const missing = item ? null : missingPin(pin)
  const name = item ? item.label : missing!.name
  // A pin whose target is not there now says so in its tooltip; the button itself stays put.
  const title = off ? (item?.detail ?? t('{name} is not available now', { name })) : name
  const short = item?.short
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        <button
          type="button"
          aria-label={name}
          aria-disabled={off || undefined}
          title={title}
          data-pinned-tab={pin}
          data-pin-unavailable={off || undefined}
          className={cn(
            'my-auto ml-1 flex h-7 shrink-0 items-center gap-1 rounded-md text-muted-foreground focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none [&_svg]:size-3.5',
            short ? 'max-w-[140px] px-1.5' : 'w-7 justify-center',
            off ? 'cursor-default opacity-40 grayscale' : 'hover:bg-accent/50 hover:text-foreground'
          )}
          onClick={() => {
            if (off) return
            focusGroup(layoutKey, groupId)
            item.run()
          }}
        >
          <span className="flex shrink-0 items-center">{item ? item.icon : missing!.icon}</span>
          {short && !off ? <span className="min-w-0 truncate text-[12px] font-medium">{short}</span> : null}
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem data-unpin-tab={pin} onSelect={() => unpinNewTabItem(pin)}>
          <PinOff className="size-4" />
          {t('Unpin')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function PinnedTabButtons({ pane }: Props) {
  const { layoutKey, toolsFolder: folderId, groupId } = pane
  const pinned = usePinnedLeaves(folderId)
  // The floating panel leaves out a pin whose target is not there (one that needs a project, or a host that
  // is not connected) instead of greying it: "this needs a project" is what the panel no longer has.
  const floating = useStore((s) => isFloating(folderId, s))
  const shown = floating ? pinned.filter(({ item }) => item !== null) : pinned
  return (
    <>
      {shown.map(({ pin, item }) => (
        <PinnedButton key={pin} layoutKey={layoutKey} groupId={groupId} pin={pin} item={item} />
      ))}
    </>
  )
}

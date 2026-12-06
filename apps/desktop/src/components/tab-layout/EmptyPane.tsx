import { Globe, SquarePen, SquareTerminal } from 'lucide-react'
import { createSession } from '@/features/threads'
import { allFolders, useStore } from '@/session-store'
import { defaultChatAgent } from '@/lib/default-chat-agent'
import { focusGroup } from './tab-group-commands'
import { newTerminalTab, openBrowserTab, openPanelTab } from './tab-model'
import { SurfaceList, type Surface } from './SurfaceList'
import { PANELS } from './project-panels'
import { t } from '@/i18n/i18n'

// What a pane with no tabs offers: the things a pane can show (SurfaceList). The + in the tab strip
// has the rest (other agents, shells, plugin panels).

export function EmptyPane({ folderId: folderId, groupId, hint }: { folderId: string; groupId: string; hint: string }) {
  // Changes and pull requests only exist for a git checkout.
  const git = useStore((s) => Boolean(allFolders(s).find((w) => w.id === folderId)?.branch))
  // New tabs join the focused group, so this pane takes focus before one opens.
  const start = (open: () => void) => () => {
    focusGroup(folderId, groupId)
    open()
  }
  // The panels a pane most often starts from, under the names their icons carry elsewhere.
  const panel = (id: string, key: string, gitOnly = false): Surface[] =>
    PANELS.filter((p) => p.id === id).map(({ label, icon: Icon }) => ({
      id,
      key,
      label,
      icon: <Icon className="size-4" />,
      open: start(() => openPanelTab(folderId, id)),
      unavailable: gitOnly && !git
    }))
  const surfaces: Surface[] = [
    { id: 'thread', key: 'N', label: t('New thread'), icon: <SquarePen className="size-4" />, open: start(() => void createSession(folderId, defaultChatAgent())) },
    { id: 'terminal', key: 'T', label: t('Terminal'), icon: <SquareTerminal className="size-4" />, open: start(() => void newTerminalTab(folderId)) },
    { id: 'browser', key: 'B', label: t('Browser'), icon: <Globe className="size-4" />, open: start(() => openBrowserTab(folderId)) },
    ...panel('panel:explorer', 'F'),
    ...panel('panel:search', '/'),
    ...panel('panel:source-control', 'D', true),
    ...panel('panel:checks', 'P', true)
  ]
  return (
    <div data-empty-pane className="flex min-h-0 flex-1 flex-col">
      <SurfaceList surfaces={surfaces} title={hint} />
    </div>
  )
}

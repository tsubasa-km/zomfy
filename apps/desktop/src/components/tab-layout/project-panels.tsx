import { Bot, CircleAlert, Files, FolderGit2, GitCompare, ListChecks, MessagesSquare, Plug, PlugZap, Search, Workflow, type LucideIcon } from 'lucide-react'
import { allFolders, useStore } from '@/session-store'
import { FileExplorer } from '@/components/right-sidebar/FileExplorer'
import { SearchPanel } from '@/components/right-sidebar/SearchPanel'
import { SourceControl } from '@/components/right-sidebar/SourceControl'
import { ChecksPanel } from '@/components/right-sidebar/checks/ChecksPanel'
import { PortsPanel } from '@/components/right-sidebar/PortsPanel'
import { SideChatPanel } from '@/components/right-sidebar/SideChatPanel'
import { AgentPanel } from '@/components/right-sidebar/AgentPanel'
import { WorkflowsPanel } from '@/components/right-sidebar/WorkflowsPanel'
import { ProjectPanel } from '@/components/right-sidebar/ProjectPanel'
import { PluginPanel } from '@/components/right-sidebar/PluginPanel'
import { ProblemsPanel } from '@/components/problems/ProblemsPanel'
import { useActivePluginPanels } from '@/plugins/plugin-registry'
import { resolvePluginPanelIcon } from '@/plugins/plugin-panel-icons'
import { t } from '@/i18n/i18n'

// A workspace's panels (once the right sidebar's): shown in a pane's pull-down drawer, or as a tab of
// their own. A panel id is `panel:<name>` for a built-in one, `plugin:<tab>` for a plugin's.

export interface ProjectPanel {
  id: string
  label: string
  icon: LucideIcon
}

export const PANELS: ProjectPanel[] = [
  { id: 'panel:explorer', label: t('Explorer'), icon: Files },
  { id: 'panel:search', label: t('Search'), icon: Search },
  { id: 'panel:source-control', label: t('Source Control'), icon: GitCompare },
  { id: 'panel:checks', label: t('Checks'), icon: ListChecks },
  { id: 'panel:problems', label: t('Problems'), icon: CircleAlert },
  { id: 'panel:ports', label: t('Ports'), icon: Plug },
  { id: 'panel:side-chat', label: t('Side chat'), icon: MessagesSquare },
  { id: 'panel:agent', label: t('Session'), icon: Bot },
  { id: 'panel:workflows', label: t('Workflows'), icon: Workflow },
  { id: 'panel:project', label: t('Project'), icon: FolderGit2 }
]

/** The panels about a project, which the floating panel, having none, does not offer. */
export const PROJECT_ONLY_PANELS: ReadonlySet<string> = new Set(['panel:workflows', 'panel:project'])

/** The built-in panels, then the enabled plugins' ones. */
export function useProjectPanels(): ProjectPanel[] {
  const plugins = useActivePluginPanels()
  return [
    ...PANELS,
    ...plugins.map((p) => ({ id: `plugin:${p.tab}`, label: `${p.title} · ${p.pluginName}`, icon: resolvePluginPanelIcon(p.icon) }))
  ]
}

/** A panel's label and icon, also for a plugin panel that is gone (its tab can still be closed). */
export function useProjectPanel(id: string): ProjectPanel {
  const found = useProjectPanels().find((p) => p.id === id)
  return found ?? { id, label: t('Panel'), icon: PlugZap }
}

/** Label for places outside React (a tab title): built-in names only, a plugin panel reads "Panel". */
export function panelLabel(id: string): string {
  return PANELS.find((p) => p.id === id)?.label ?? t('Panel')
}

export function ProjectPanelView({ id, folderId: folderId }: { id: string; folderId: string }) {
  const name = useStore((s) => allFolders(s).find((w) => w.id === folderId)?.name ?? '')
  const plugin = useActivePluginPanels().find((p) => `plugin:${p.tab}` === id)
  if (plugin) return <PluginPanel key={`${plugin.tab}:${folderId}`} panel={plugin} folderId={folderId} />
  switch (id) {
    case 'panel:explorer':
      return <FileExplorer key={folderId} folderId={folderId} rootName={name} />
    case 'panel:search':
      return <SearchPanel key={folderId} folderId={folderId} />
    case 'panel:source-control':
      return <SourceControl key={folderId} folderId={folderId} />
    case 'panel:checks':
      return <ChecksPanel key={folderId} folderId={folderId} />
    case 'panel:problems':
      return <ProblemsPanel key={folderId} folderId={folderId} />
    case 'panel:ports':
      return <PortsPanel key={folderId} folderId={folderId} />
    case 'panel:side-chat':
      return <SideChatPanel key={folderId} folderId={folderId} />
    case 'panel:agent':
      return <AgentPanel key={folderId} folderId={folderId} />
    case 'panel:workflows':
      return <WorkflowsPanel key={folderId} folderId={folderId} />
    case 'panel:project':
      return <ProjectPanel key={folderId} folderId={folderId} />
    default:
      return <div className="m-auto px-4 text-center text-sm text-muted-foreground">{t('This panel is no longer available.')}</div>
  }
}

import { allProjects, allWorkspaces, useStore } from '@/session-store'
import { projectOfThread } from '@/features/threads'
import { sameProject, type ProjectRef } from '@/features/projects'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { ProjectBadge } from '@/components/sidebar/project-mark'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { tabWorkspaceId, type WorkspaceTab } from './workspace-tab-model'
import { t } from '@/i18n/i18n'

// A tab of another project than its pane's shows that project's mark before its own icon
// (docs/specs/project-panes.md, "Tabs of other projects"): the colour and initials the sidebar gives the
// project, or No project's dashed square. Tabs of the pane's project and browser tabs show none.

/** The tab's project as a key the store can compare: 'none' for No project, null for a tab of none. */
function useTabProjectKey(tab: WorkspaceTab): string | null {
  return useStore((s) => {
    if (tab.kind === 'browser') return null
    // A New thread tab is a tab of the project its thread starts in (docs/specs/project-panes.md).
    if (tab.kind === 'start' && !tab.start.workspaceId) return tab.start.project ? `${tab.start.project.hostId}
${tab.start.project.projectId}` : 'none'
    if (tab.kind === 'start') {
      const folder = allWorkspaces(s).find((w) => w.id === tab.start.workspaceId)
      return folder ? (folder.projectId ? `${folder.hostId}
${folder.projectId}` : 'none') : null
    }
    if (tab.kind === 'chat') {
      const project = projectOfThread(tab.session)
      return project ? `${project.hostId}\n${project.projectId}` : 'none'
    }
    const folder = allWorkspaces(s).find((w) => w.id === tabWorkspaceId(tab))
    if (!folder) return null
    return folder.projectId ? `${folder.hostId}\n${folder.projectId}` : 'none'
  })
}

export function TabProjectMark({ tab, paneProject }: { tab: WorkspaceTab; paneProject: ProjectRef | null | undefined }) {
  const key = useTabProjectKey(tab)
  const catalog = useProjectCatalog()
  const name = useStore((s) => {
    if (!key || key === 'none') return null
    const [hostId, projectId] = key.split('\n')
    const project = allProjects(s.hosts).find((p) => p.hostId === hostId && p.id === projectId)
    return project ? projectLabel(project) : null
  })
  if (key === null || paneProject === undefined) return null
  const project: ProjectRef | null = key === 'none' ? null : { hostId: key.split('\n')[0]!, projectId: key.split('\n')[1]! }
  if (sameProject(project, paneProject, catalog)) return null
  return (
    <span data-tab-project-mark={key === 'none' ? 'none' : key.replace('\n', ':')} title={name ?? t('No project')} className="flex shrink-0">
      {key === 'none' ? (
        <span aria-hidden className="h-4 w-[18px] rounded-[4px] border border-dashed border-muted-foreground/60" />
      ) : (
        <ProjectBadge name={name ?? '?'} />
      )}
    </span>
  )
}

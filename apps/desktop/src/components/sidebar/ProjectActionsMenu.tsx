import { Fragment } from 'react'
import { Settings2, Unlink, Workflow as WorkflowIcon } from 'lucide-react'
import type { HostId, HostedProject } from '@/session-store'
import { ProjectMenuItems } from '@/components/sidebar/WorkspaceMenu'
import type { SidebarActions } from '@/components/sidebar/sidebar-actions'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { detachFromProject } from '@/stores/project-catalog-store'
import { openWorkflows } from '@/stores/workflows-store'
import { t } from '@/i18n/i18n'

// A project's "…" menu on its sidebar card (docs/specs/projects-across-hosts.md): the project's own
// actions only. Worktrees are Zomfy's and its agents'; where a thread runs is picked as it starts.

let current: SidebarActions | null = null

/** The sidebar root, which owns the dialogs these items open, hands its actions over here. */
export function setSidebarActions(actions: SidebarActions): void {
  current = actions
}

/** Null where no sidebar is mounted (a workspace's own window). */
export function sidebarActions(): SidebarActions | null {
  return current
}

export function ProjectActionsMenuItems({
  project,
  actions,
  copies = [],
  badgeFor
}: {
  project: HostedProject
  actions: SidebarActions
  /** The same project on other hosts, listed with it in the sidebar. */
  copies?: HostedProject[]
  badgeFor?: (hostId: HostId) => string | null
}) {
  const label = projectLabel(project)
  return (
    <>
      <ProjectMenuItems
        hostId={project.hostId}
        path={project.path}
        onSettings={() => actions.projectSettings(project)}
        onRemove={() => actions.removeProject(project)}
        extra={
          <DropdownMenuItem
            data-project-action="workflows"
            onSelect={() => openWorkflows({ hostId: project.hostId, projectId: project.id, projectName: label })}
          >
            <WorkflowIcon className="size-3.5" />
            {t('Workflows…')}
          </DropdownMenuItem>
        }
      />
      {copies.map((copy) => (
        <Fragment key={copy.id}>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
            {t('{project} on {host}', { project: projectLabel(copy), host: badgeFor?.(copy.hostId) ?? copy.hostId })}
          </DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => actions.projectSettings(copy)}>
            <Settings2 className="size-3.5" />
            {t('Project Settings…')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void detachFromProject({ hostId: copy.hostId, projectId: copy.id })}>
            <Unlink className="size-3.5" />
            {t('Detach from {project}', { project: label })}
          </DropdownMenuItem>
        </Fragment>
      ))}
    </>
  )
}

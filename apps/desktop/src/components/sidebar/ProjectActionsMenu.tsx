import { Fragment } from 'react'
import { GitBranch, Settings2, Trash2, Unlink, Workflow as WorkflowIcon } from 'lucide-react'
import { type HostedProject, type HostedWorkspace } from '@/session-store'
import type { HostId } from '@/features/projects'
import { selectWorkspace } from '@/app/thread-navigation'
import { ProjectMenuItems } from '@/components/sidebar/WorkspaceMenu'
import type { SidebarActions } from '@/components/sidebar/sidebar-actions'
import { projectLabel, workspaceLabel } from '@/components/sidebar/workspace-visibility'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { detachFromProject } from '@/stores/project-catalog-store'
import { openWorkflows } from '@/stores/workflows-store'
import { t } from '@/i18n/i18n'

// A project's "…" menu on its sidebar card (docs/specs/projects-across-hosts.md): the project's own
// actions, and its worktrees no thread works in, to open or delete. Worktrees are otherwise Zomfy's
// and its agents'; where a thread runs is picked as it starts.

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
  badgeFor,
  idleWorktrees = []
}: {
  project: HostedProject
  actions: SidebarActions
  /** The same project on other hosts, listed with it in the sidebar. */
  copies?: HostedProject[]
  badgeFor?: (hostId: HostId) => string | null
  /** Its worktrees no thread works in (lib/idle-worktrees.ts); the submenu shows only with some. */
  idleWorktrees?: HostedWorkspace[]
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
          <>
            <DropdownMenuItem
              data-project-action="workflows"
              onSelect={() => openWorkflows({ hostId: project.hostId, projectId: project.id, projectName: label })}
            >
              <WorkflowIcon className="size-3.5" />
              {t('Workflows…')}
            </DropdownMenuItem>
            {idleWorktrees.length > 0 && <IdleWorktreesSubmenu worktrees={idleWorktrees} onDelete={actions.remove} />}
          </>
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

/** Branches with no thread ›: each opens its worktree; its bin asks to delete it (DeleteWorkspaceDialog). */
function IdleWorktreesSubmenu({ worktrees, onDelete }: { worktrees: HostedWorkspace[]; onDelete: SidebarActions['remove'] }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-project-action="idle-worktrees">
        <GitBranch className="size-3.5" />
        {t('Branches with no thread')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-w-80 min-w-48">
        {worktrees.map((w) => {
          const branch = w.branch ?? workspaceLabel(w)
          return (
            <div key={w.id} className="flex items-center" data-idle-worktree={w.id}>
              <DropdownMenuItem className="min-w-0 flex-1" title={w.path} onSelect={() => selectWorkspace(w.id)}>
                <GitBranch className="size-3.5 opacity-70" />
                <span className="min-w-0 truncate font-mono text-[11px]">{branch}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                className="shrink-0 px-1.5 text-muted-foreground data-[highlighted]:text-destructive [&_svg]:text-current"
                aria-label={t('Delete {branch}…', { branch })}
                title={t('Delete {branch}…', { branch })}
                data-idle-worktree-delete={w.id}
                onSelect={() => onDelete(w)}
              >
                <Trash2 className="size-3.5" />
              </DropdownMenuItem>
            </div>
          )
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

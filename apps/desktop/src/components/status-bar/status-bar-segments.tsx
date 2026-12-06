import type { ReactNode } from 'react'
import { CircleX, GitBranch, PanelsTopLeft, Settings, TriangleAlert, ZoomIn } from 'lucide-react'
import {
  allProjects,
  findWorkspace,
  floatingWorkspaceId,
  getState,
  setDashboardOpen,
  setFloating,
  useStore
} from '@/session-store'
import { setRightSidebar } from '@/app/right-sidebar'
import { isThreadInFolder, useThreads, useThreadsWith } from '@/features/threads'
import { openSettings } from '@/stores/app-overlay-store'
import { requestDrawer } from '@/stores/drawer-request-store'
import { countProblems, useWorkspaceProblems } from '@/lib/lsp/problems-store'
import { setSetting, useSetting } from '@/stores/settings-store'
import { FloatingWorkspaceTriggerMenu } from '@/components/floating-workspace/FloatingWorkspaceTriggerMenu'
import { useFloatingWorkspaceTrigger } from '@/components/floating-workspace/use-floating-workspace-trigger'
import { useShortcutLabel } from '@/keybindings/keybinding-registry'
import { jumpToAgentNeedingYou } from '@/lib/workspace-navigation'
import { zoomPercent } from '@/lib/ui-zoom'
import { AgentQuestionIcon } from '@/components/AgentQuestionIcon'
import { AgentWorkingSpinner } from '@/components/AgentWorkingSpinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { HostsMenu } from './HostsMenu'
import { cn } from '@/lib/utils'
import { registerStatusBarItem } from './status-bar-registry'
import { EditorStatusSlot } from '@/components/editor/EditorStatus'
import { OWN_TITLE_BAR } from '@/components/TitleBar'
import { t } from '@/i18n/i18n'
import { projectLabel } from '@/components/sidebar/workspace-visibility'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { useFrontTab } from '@/lib/front-tab'

// Built-in segments, styled like Orca's (SshStatusSegment, the floating-terminal toggle):
// compact text-xs buttons with a hover wash, each with a tooltip.

export function Segment({
  label,
  tooltip,
  onClick,
  children,
  className
}: {
  label: string
  tooltip: ReactNode
  onClick?: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-muted-foreground hover:bg-accent/70 hover:text-foreground', className)}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

function BranchSegment() {
  const front = useFrontTab().folderId
  const workspaceId = useStore((s) => (s.dashboardOpen ? null : front))
  useStore((s) => s.hosts)
  // Re-renders when a project is renamed: its name is in the catalog.
  useProjectCatalog()
  const workspace = workspaceId ? findWorkspace(workspaceId) : null
  const label = useShortcutLabel('sidebar.sourceControl.toggle')
  if (!workspace) return null
  const branch = workspace.branch ?? (workspace.projectId ? t('detached') : t('folder'))
  // The window has no header naming the workspace in front, so this segment does: its project, then its branch.
  const project = allProjects().find((p) => p.hostId === workspace.hostId && p.id === workspace.projectId)
  const text = project ? `${projectLabel(project)} · ${branch}` : workspace.scratch ? t('Quick thread') : branch
  return (
    <Segment
      label={t('Branch {name}', { name: branch })}
      tooltip={`${workspace.displayName ?? workspace.name} · ${t('Source Control')}${label ? ` (${label})` : ''}`}
      onClick={() => setRightSidebar({ open: true, tab: 'source-control' })}
    >
      <GitBranch className="size-3" />
      <span className="max-w-64 truncate" data-status-branch>
        {text}
      </span>
    </Segment>
  )
}

function AgentsSegment() {
  const working = useThreads((threads) => threads.filter((x) => x.status === 'working').length)
  const waiting = useThreads((threads) => threads.filter((x) => x.status === 'needs-you').length)
  const total = useThreads((threads) => threads.length)
  const jump = useShortcutLabel('agent.jumpToNeedsYou')
  const dashboard = useShortcutLabel('dashboard.toggle')
  if (total === 0) return null
  return (
    <Segment
      label={t('Agents')}
      tooltip={
        waiting > 0
          ? `${t('{n} waiting on you · click to jump', { n: waiting })}${jump ? ` (${jump})` : ''}`
          : `${t(total === 1 ? '{n} agent session · open dashboard' : '{n} agent sessions · open dashboard', { n: total })}${dashboard ? ` (${dashboard})` : ''}`
      }
      onClick={() => {
        if (!jumpToAgentNeedingYou()) setDashboardOpen(!getState().dashboardOpen)
      }}
    >
      <span data-status-agents className="inline-flex items-center gap-2">
        {waiting > 0 ? (
          <span className="inline-flex items-center gap-1 text-agent-question">
            <AgentQuestionIcon className="size-3" />
            {waiting}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1">
          {working > 0 ? <AgentWorkingSpinner className="size-2.5" /> : <span className="inline-block size-2 rounded-full bg-muted-foreground/40" />}
          <span className="tabular-nums">{working > 0 ? working : total}</span>
        </span>
      </span>
    </Segment>
  )
}

/** Errors and warnings in the front workspace's open files; opens the Problems panel. */
function ProblemsSegment() {
  const front = useFrontTab().folderId
  const workspaceId = useStore((s) => (s.dashboardOpen ? null : front))
  const hasFiles = useStore((s) => s.editorTabs.some((tab) => tab.kind === 'file' && tab.workspaceId === workspaceId))
  const { errors, warnings } = countProblems(useWorkspaceProblems(workspaceId))
  if (!workspaceId || !hasFiles) return null
  return (
    <Segment
      label={t('Problems')}
      tooltip={t('{errors} errors, {warnings} warnings in the open files', { errors, warnings })}
      onClick={() => requestDrawer(workspaceId, 'panel:problems', 'show')}
    >
      <span data-status-problems className="inline-flex items-center gap-2">
        <span className={cn('inline-flex items-center gap-1', errors > 0 && 'text-destructive')}>
          <CircleX className="size-3" />
          {errors}
        </span>
        <span className={cn('inline-flex items-center gap-1', warnings > 0 && 'text-status-warning')}>
          <TriangleAlert className="size-3" />
          {warnings}
        </span>
      </span>
    </Segment>
  )
}

function ZoomSegment() {
  const level = useSetting('uiZoomLevel')
  const reset = useShortcutLabel('zoom.reset')
  if (level === 0) return null
  return (
    <Segment label={t('UI zoom')} tooltip={`${t('Reset zoom')}${reset ? ` (${reset})` : ''}`} onClick={() => setSetting('uiZoomLevel', 0)}>
      <ZoomIn className="size-3" />
      {zoomPercent(level)}%
    </Segment>
  )
}

function FloatingWorkspaceSegment() {
  const floatingId = useStore((s) => floatingWorkspaceId(s))
  const open = useStore((s) => s.floating.open)
  const waiting = useThreads((threads) => threads.some((x) => floatingId !== null && isThreadInFolder(x, floatingId) && x.status === 'needs-you'))
  const unread = useThreadsWith((threads, s) => threads.some((x) => floatingId !== null && isThreadInFolder(x, floatingId) && s.unread[x.id] === true))
  const label = useShortcutLabel('floatingWorkspace.toggle')
  const { statusBar } = useFloatingWorkspaceTrigger()
  // Orca shows this only when the toggle lives in the status bar; otherwise it is the floating button.
  if (!floatingId || !statusBar) return null
  const attention = !open && (waiting || unread)
  return (
    <FloatingWorkspaceTriggerMenu currentLocation="status-bar" className="inline-flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={attention ? t('Floating workspace, new activity') : t('Floating workspace')}
            aria-pressed={open}
            onClick={() => setFloating({ open: !open })}
            // In the accent colour, a size up from its neighbours: tucked into the status bar it must still
            // be easy to find, or the person forgets the floating workspace is there.
            className={cn(
              'relative inline-flex h-5 cursor-pointer items-center justify-center rounded-md border px-1.5 shadow-xs transition-colors',
              open
                ? 'border-highlight bg-highlight text-white hover:bg-highlight/90'
                : 'border-highlight/40 bg-highlight/10 text-highlight hover:bg-highlight/20'
            )}
          >
            <PanelsTopLeft className="size-4" />
            {attention ? <span aria-hidden className="pointer-events-none absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-500 ring-1 ring-secondary" /> : null}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {t('Floating workspace')}
          {label ? ` (${label})` : ''}
        </TooltipContent>
      </Tooltip>
    </FloatingWorkspaceTriggerMenu>
  )
}

function SettingsSegment() {
  const label = useShortcutLabel('app.settings')
  return (
    <Segment label={t('Settings')} tooltip={`${t('Settings')}${label ? ` (${label})` : ''}`} onClick={() => openSettings()}>
      <Settings className="size-3.5" />
    </Segment>
  )
}

registerStatusBarItem({ id: 'hosts', label: t('Hosts'), side: 'left', order: 0, render: () => <HostsMenu /> })
registerStatusBarItem({ id: 'branch', label: t('Branch'), side: 'left', order: 10, render: () => <BranchSegment /> })
registerStatusBarItem({ id: 'agents', label: t('Agent activity'), side: 'left', order: 20, render: () => <AgentsSegment /> })
registerStatusBarItem({ id: 'problems', label: t('Problems'), side: 'left', order: 30, render: () => <ProblemsSegment /> })
registerStatusBarItem({ id: 'editor', label: t('Editor file details'), side: 'right', order: 70, render: () => <EditorStatusSlot /> })
registerStatusBarItem({ id: 'zoom', label: t('UI zoom'), side: 'right', order: 80, render: () => <ZoomSegment /> })
registerStatusBarItem({ id: 'floating-workspace', label: t('Floating workspace'), side: 'right', order: 90, render: () => <FloatingWorkspaceSegment /> })
// Where the window draws its own title bar, Settings sits there instead.
if (!OWN_TITLE_BAR) registerStatusBarItem({ id: 'settings', label: t('Settings'), side: 'right', order: 100, pinned: true, render: () => <SettingsSegment /> })

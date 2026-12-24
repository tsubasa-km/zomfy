import { useEffect, useRef } from 'react'
import { connectAllHosts } from '@/daemon-connection'
import { useStore } from '@/session-store'
import { useAppOverlays } from '@/stores/app-overlay-store'
import { Sidebar } from '@/components/Sidebar'
import { FloatingPane } from '@/components/FloatingPane'
import { OWN_TITLE_BAR, TitleBar } from '@/components/TitleBar'
import { ChatLightbox } from '@/components/native-chat/ChatLightbox'
import { PointerDragLayer } from '@/components/PointerDragLayer'
import { Toaster } from '@/components/ui/sonner'
import { WorkflowStartConfirmDialog } from '@/components/workflows/WorkflowStartConfirm'
import { UntitledDialogs } from '@/components/editor/untitled-save'
import { ImportDialog } from '@/components/import/ImportDialog'
import { AgentDashboard } from '@/components/AgentDashboard'
import { SettingsPage } from '@/components/settings/SettingsPage'
import { AutomationsPage } from '@/components/automations/AutomationsPage'
import { useAutomationState } from '@/stores/automation-store'
import { closePagesBesideSidebar, useOnePageAtATime, usePageOverTabs } from '@/lib/app-pages'
import { MasterPage } from '@/components/master/MasterPage'
import { SkillsPage } from '@/components/skills/SkillsPage'
import { ProjectsPage } from '@/components/projects/ProjectsPage'
import { installSkillsCommands } from '@/components/skills/skills-commands'
import { installChatCommands } from '@/components/native-chat/native-chat-commands'
import { usePluginBootstrap } from '@/plugins/plugin-registry'
import { OnboardingGate, installOnboardingCommands } from '@/components/onboarding/OnboardingFlow'
import { TourGate, installTourCommands } from '@/components/tour/GuidedTour'
import { QuickOpen } from '@/components/QuickOpen'
import { CommandPalette } from '@/components/CommandPalette'
import { StatusBar } from '@/components/status-bar/StatusBar'
import { FolderBoard } from '@/components/sidebar/FolderBoard'
import { TasksPage } from '@/components/tasks/TasksPage'
import { MainArea } from '@/components/MainArea'
import { WorkflowsPage } from '@/components/workflows/WorkflowsPage'
import { useWorkflowsPage } from '@/stores/workflows-store'
import { installPaneWindows } from '@/lib/windows'
import { watchWindowFocus } from '@/stores/pane-windows-store'
import { moveOldStartTab } from '@/app/start-tabs'
import { listenForWindowDrops } from '@/components/tab-layout/window-drop'
import { WINDOW_TABS } from '@/lib/window-role'
import { useTasks } from '@/stores/tasks-store'
import { useSidebarStore } from '@/stores/sidebar-store'
import { installAgentNotifications } from '@/agent-notifications'
import { installNotificationClicks } from '@/app/notification-click'
import { installAppCommands } from '@/keybindings/app-commands'
import { InboxPanel } from '@/components/inbox/InboxPanel'
import { installInbox } from '@/components/inbox/inbox-registrations'
import { installKeybindingDispatcher } from '@/keybindings/keybinding-registry'
import { TooltipProvider } from '@/components/ui/tooltip'
import { installTheme } from '@/lib/theme'
import { listenForDashboardPicks } from '@/lib/dashboard-window'
import { installTraySync } from '@/lib/tray-sync'
import { CloseGuardDialog, installCloseGuard } from '@/lib/close-guard'
import { installAppUpdates, UpdateConfirmDialog } from '@/lib/app-update'
import { installTerminalCommands } from '@/components/tab-layout/terminal-commands'
import { installWorkflowsCommands } from '@/lib/workflows-entry'
import { installProjectGridPreview, ProjectGridPreview, useProjectGridPreview } from '@/components/layout-preview/ProjectGridPreview'
import { installUiZoom } from '@/lib/ui-zoom'
import '@/assets/main.css'
import { useFrontTab } from '@/lib/front-tab'
import { startComputerUse } from '@/features/computer-use'

installTheme()
installUiZoom()
installAgentNotifications()
installNotificationClicks()
installAppCommands()
installInbox()
installSkillsCommands()
installChatCommands()
installOnboardingCommands()
installTourCommands()
installTraySync()
installCloseGuard()
installAppUpdates()
installTerminalCommands()
installWorkflowsCommands()
installProjectGridPreview()
startComputerUse()

/**
 * A chat brought to the front (from the palette, a notification, a link) leaves the pages beside
 * the sidebar. Its own component: every chat switch changes what it watches, and the whole window
 * would render again with it.
 */
function LeavePagesForFrontChat() {
  const open = usePageOverTabs()
  const { folderId, tabId } = useFrontTab()
  const front = folderId ? `${folderId}:${tabId ?? ''}` : ''
  const frontBefore = useRef(front)
  useEffect(() => {
    if (frontBefore.current === front) return
    frontBefore.current = front
    if (open) closePagesBesideSidebar()
  }, [front, open])
  return null
}

export default function App() {
  const dashboardOpen = useStore((s) => s.dashboardOpen)
  const settingsOpen = useAppOverlays((s) => s.settings.open)
  const automationsOpen = useAutomationState((s) => s.pageOpen)
  const skillsOpen = useAppOverlays((s) => s.skills)
  const projectsOpen = useAppOverlays((s) => s.projects)
  const masterChat = useAppOverlays((s) => s.master)
  usePluginBootstrap()
  const boardOpen = useSidebarStore((s) => s.boardOpen)
  const tasksOpen = useTasks((s) => s.open)
  const workflowsPage = useWorkflowsPage()
  const gridPreview = useProjectGridPreview()
  useOnePageAtATime({
    workflows: workflowsPage !== null,
    dashboard: dashboardOpen,
    board: boardOpen,
    tasks: tasksOpen,
    automations: automationsOpen,
    skills: skillsOpen,
    projects: projectsOpen,
    master: masterChat !== null
  })

  useEffect(() => {
    // index.html shows a themed boot screen until the shell mounts.
    document.getElementById('boot')?.remove()
    // Once: the one New thread tab older versions kept becomes a pane's (app/start-tabs).
    moveOldStartTab()
    connectAllHosts()
    const stopPicks = listenForDashboardPicks()
    const stopKeys = installKeybindingDispatcher()
    const stopWindows = installPaneWindows()
    // Which window the person uses, so a new tab no window holds goes there (docs/specs/open-in-new-window.md).
    const stopFocus = watchWindowFocus(WINDOW_TABS)
    const stopDrops = listenForWindowDrops()
    return () => {
      stopPicks()
      stopKeys()
      stopWindows()
      stopFocus()
      stopDrops()
    }
  }, [])

  return (
    <TooltipProvider delayDuration={300}>
      <LeavePagesForFrontChat />
      <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
        {OWN_TITLE_BAR && <TitleBar />}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <Sidebar />
          {/* Every page a sidebar row opens covers the main area only, so the sidebar stays beside it (docs/specs/sidebar-pages.md). */}
          <div className="relative flex min-w-0 flex-1">
            {/* isolate: the panes' own layers (a split's focus outline, drop hints) stay under the pages laid over the main area. */}
            <main className="isolate flex min-w-0 flex-1">
              {gridPreview ? (
                <ProjectGridPreview />
              ) : workflowsPage ? (
                <WorkflowsPage
                  key={`${workflowsPage.hostId}:${workflowsPage.projectId}:${workflowsPage.runId ?? ''}`}
                  target={workflowsPage}
                />
              ) : dashboardOpen ? (
                <AgentDashboard />
              ) : boardOpen ? (
                <FolderBoard />
              ) : tasksOpen ? (
                <TasksPage />
              ) : (
                <MainArea />
              )}
            </main>
            {/* The views stay mounted underneath to keep their state. */}
            {automationsOpen && (
              <div className="absolute inset-0 z-20 flex">
                <AutomationsPage />
              </div>
            )}
            {projectsOpen && (
              <div className="absolute inset-0 z-20 flex">
                <ProjectsPage />
              </div>
            )}
            {skillsOpen && (
              <div className="absolute inset-0 z-20 flex">
                <SkillsPage />
              </div>
            )}
            {masterChat !== null && (
              <div className="absolute inset-0 z-20 flex">
                <MasterPage chatId={masterChat} />
              </div>
            )}
          </div>
          {/* Orca's settings replace the app view. */}
          {settingsOpen && (
            <div className="absolute inset-0 z-30 flex">
              <SettingsPage />
            </div>
          )}
        </div>
        <StatusBar />
      </div>
      <FloatingPane />
      <Toaster />
      <ChatLightbox />
      <WorkflowStartConfirmDialog />
      <UntitledDialogs />
      <ImportDialog />
      <CloseGuardDialog />
      <UpdateConfirmDialog />
      <InboxPanel />
      <QuickOpen />
      <CommandPalette />
      <OnboardingGate />
      <TourGate />
      <PointerDragLayer />
    </TooltipProvider>
  )
}

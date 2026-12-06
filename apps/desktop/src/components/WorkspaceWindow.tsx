import { useEffect, useRef } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { Window, getCurrentWindow } from '@tauri-apps/api/window'
import { AppWindow, Undo2 } from 'lucide-react'
import { connectAllHosts } from '@/daemon-connection'
import { getState, useStore } from '@/session-store'
import { selectSession, selectWorkspace, showTab } from '@/app/thread-navigation'
import { useThreads } from '@/features/threads'
import { WorkspaceTabs } from '@/components/WorkspaceTabs'
import { OWN_TITLE_BAR, TitleBar } from '@/components/TitleBar'
import { DragChip, PointerDragLayer } from '@/components/PointerDragLayer'
import { usePaneTitle } from '@/components/WorkspaceColumns'
import { paneDrag } from '@/components/pane-drop'
import { Toaster } from '@/components/ui/sonner'
import { ChatLightbox } from '@/components/native-chat/ChatLightbox'
import { WorkflowStartConfirmDialog } from '@/components/workflows/WorkflowStartConfirm'
import { UntitledDialogs } from '@/components/editor/untitled-save'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { installKeybindingDispatcher } from '@/keybindings/keybinding-registry'
import { installChatCommands } from '@/components/native-chat/native-chat-commands'
import { WINDOW_ID, WINDOW_SESSION_ID, WINDOW_WORKSPACE_ID } from '@/lib/window-role'
import { SHOW_EVENT, returnByDrop, returnToMainWindow, workspaceWindowTitle } from '@/lib/workspace-window'
import { listen } from '@tauri-apps/api/event'
import { closeEmptyPaneWindow, installPaneWindow, SHOW_TAB_EVENT } from '@/lib/pane-window'
import { listenForWindowDrops } from '@/components/tab-layout/window-drop'
import { watchWindowFocus } from '@/stores/pane-windows-store'
import { useTabLayout } from '@/stores/tab-layout-store'
import { installTheme } from '@/lib/theme'
import { installUiZoom } from '@/lib/ui-zoom'
import '@/assets/main.css'
import { t } from '@/i18n/i18n'

installTheme()
installUiZoom()
installChatCommands()
if (WINDOW_WORKSPACE_ID) selectWorkspace(WINDOW_WORKSPACE_ID)

/** Root of a window other than the main one: a pane window, or (until plan leaf W5) a workspace popped out the old way. */
export default function WorkspaceWindow() {
  return WINDOW_ID ? <PaneWindow id={WINDOW_ID} /> : <PoppedOutWorkspace />
}

/**
 * A pane window (docs/specs/open-in-new-window.md): Zomfy's title bar over split project panes kept under the
 * window's id, as the main window's are; the left sidebar and the status bar are the main window's only.
 */
function PaneWindow({ id }: { id: string }) {
  const tabCount = useTabLayout((s) => Object.values(s.layouts[id]?.groups ?? {}).reduce((n, g) => n + g.tabOrder.length, 0))
  const hadTabs = useRef(false)

  useEffect(() => {
    document.getElementById('boot')?.remove()
    connectAllHosts()
    const stopKeys = installKeybindingDispatcher()
    const stopFocus = watchWindowFocus(id)
    const stopWindow = installPaneWindow(id)
    // Another window asks for a tab this one holds (a thread picked in the main window's sidebar).
    const unlistenShow = isTauri() ? listen<string>(SHOW_TAB_EVENT, (event) => showTab(event.payload)) : null
    const stopDrops = listenForWindowDrops()
    return () => {
      stopKeys()
      stopFocus()
      stopWindow()
      void unlistenShow?.then((stop) => stop())
      stopDrops()
    }
  }, [id])

  // Its last tab gone elsewhere (dragged to another window, closed), the window closes by itself.
  useEffect(() => {
    if (tabCount > 0) hadTabs.current = true
    else if (hadTabs.current) closeEmptyPaneWindow()
  }, [tabCount])

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
        {OWN_TITLE_BAR && <TitleBar />}
        <main className="flex min-h-0 min-w-0 flex-1">
          <WorkspaceTabs workspaceId={id} emptyHint={t('No tabs yet. Start one here, or find more under + in the tab bar.')} />
        </main>
      </div>
      <PointerDragLayer />
      <Toaster />
      <ChatLightbox />
      <WorkflowStartConfirmDialog />
      <UntitledDialogs />
    </TooltipProvider>
  )
}

/** Root of a workspace popped out into its own window the old way: its tabs, each with its drawer, and no app chrome. */
function PoppedOutWorkspace() {
  const workspaceId = WINDOW_WORKSPACE_ID
  const known = useStore((s) => Object.values(s.hosts).some((h) => h.harness?.workspaces.some((w) => w.id === workspaceId)))

  useEffect(() => {
    document.getElementById('boot')?.remove()
    connectAllHosts()
    const stopKeys = installKeybindingDispatcher()
    if (!isTauri()) return stopKeys
    // Closing the app's main window takes its pop-outs with it.
    const unlisten = Window.getByLabel('main').then((main) =>
      main?.once('tauri://destroyed', () => void getCurrentWindow().close())
    )
    // Another of this workspace's chats dragged out of the main window comes to the front here.
    const unlistenShow = listen<string>(SHOW_EVENT, (event) => selectSession(event.payload))
    return () => {
      stopKeys()
      void unlisten.then((stop) => stop?.())
      void unlistenShow.then((stop) => stop())
    }
  }, [])

  useEffect(() => {
    if (!workspaceId || !known) return
    // The store drops an active workspace its host has not listed yet; take it back once listed.
    if (getState().activeWorkspaceId !== workspaceId) selectWorkspace(workspaceId)
    if (isTauri()) void getCurrentWindow().setTitle(workspaceWindowTitle(workspaceId))
  }, [workspaceId, known])

  // The chat this window was opened for comes to the front once its host has listed it.
  const sessionKnown = useThreads((threads) => WINDOW_SESSION_ID !== null && threads.some((x) => x.id === WINDOW_SESSION_ID))
  useEffect(() => {
    if (known && sessionKnown && WINDOW_SESSION_ID) selectSession(WINDOW_SESSION_ID)
  }, [known, sessionKnown])

  if (!workspaceId) return null
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground">
        {/* Zomfy's own title bar, as the main window's (docs/specs/open-in-new-window.md). */}
        {OWN_TITLE_BAR && <TitleBar />}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {known && <WindowPaneHeader workspaceId={workspaceId} />}
          {known ? (
            <div className="flex min-h-0 min-w-0 flex-1">
              <WorkspaceTabs
                workspaceId={workspaceId}
                emptyHint={t('No tabs yet. Start one here, or find more under + in the tab bar.')}
                trailing={
                  <div className="flex items-center gap-0.5 pr-1">
                    {isTauri() && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t('Back to the main window')}
                        title={t('Back to the main window')}
                        onClick={() => void returnToMainWindow(workspaceId)}
                      >
                        <Undo2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="m-auto text-sm text-muted-foreground">{t('Connecting…')}</div>
          )}
        </main>
      </div>
      <PointerDragLayer />
      <Toaster />
      <ChatLightbox />
      <WorkflowStartConfirmDialog />
      <UntitledDialogs />
    </TooltipProvider>
  )
}

/** The pane's name, as in the main window; dropped on the main window, the workspace goes back into the pane under it. */
function WindowPaneHeader({ workspaceId }: { workspaceId: string }) {
  const { title, detail } = usePaneTitle(workspaceId)
  return (
    <div
      data-column-header
      title={t('Drag onto the main window to put this workspace back there')}
      className="flex h-10 shrink-0 cursor-grab items-center gap-1.5 border-b border-border pr-1.5 pl-3 select-none active:cursor-grabbing"
      onPointerDown={(event) => {
        if (!isTauri()) return
        paneDrag.begin(event, {
          payload: () => ({ workspaceId }),
          preview: <DragChip label={title} icon={<AppWindow className="size-3.5" />} />,
          onDropOutside: (_item, screen) => void returnByDrop(workspaceId, screen)
        })
      }}
    >
      <span className="shrink-0 text-sm font-medium text-foreground">{title}</span>
      {detail && <span className="min-w-0 truncate text-xs text-muted-foreground">{detail}</span>}
    </div>
  )
}

import { useEffect, useRef } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { connectAllHosts } from '@/daemon-connection'
import { showTab } from '@/app/thread-navigation'
import { PaneArea } from '@/components/PaneArea'
import { OWN_TITLE_BAR, TitleBar } from '@/components/TitleBar'
import { PointerDragLayer } from '@/components/PointerDragLayer'
import { Toaster } from '@/components/ui/sonner'
import { ChatLightbox } from '@/components/native-chat/ChatLightbox'
import { ProjectDialogs } from '@/components/sidebar/ProjectDialogs'
import { WorkflowStartConfirmDialog } from '@/components/workflows/WorkflowStartConfirm'
import { UntitledDialogs } from '@/components/editor/untitled-save'
import { TooltipProvider } from '@/components/ui/tooltip'
import { installKeybindingDispatcher } from '@/keybindings/keybinding-registry'
import { installChatCommands } from '@/components/native-chat/native-chat-commands'
import { WINDOW_ID } from '@/lib/window-role'
import { listen } from '@tauri-apps/api/event'
import { closeEmptyPaneWindow, installPaneWindow, SHOW_TAB_EVENT } from '@/lib/pane-window'
import { listenForWindowDrops } from '@/components/tab-layout/window-drop'
import { removePaneWindow, watchWindowFocus } from '@/stores/pane-windows-store'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { closeWindowTabs } from '@/components/tab-layout/close-window-tabs'
import { useTabLayout } from '@/features/layout'
import { installTheme } from '@/lib/theme'
import { installUiZoom } from '@/lib/ui-zoom'
import '@/assets/main.css'
import { t } from '@/i18n/i18n'

installTheme()
installUiZoom()
installChatCommands()

/** Root of a window other than the main one and the dashboard: a pane window. */
export default function PaneWindow() {
  return WINDOW_ID ? <PaneWindowBody id={WINDOW_ID} /> : null
}

/**
 * A pane window (docs/specs/open-in-new-window.md): Zomfy's title bar over split project panes kept under the
 * window's id, as the main window's are; the left sidebar and the status bar are the main window's only.
 */
function PaneWindowBody({ id }: { id: string }) {
  const tabCount = useTabLayout((s) => Object.values(s.layouts[id]?.groups ?? {}).reduce((n, g) => n + g.tabOrder.length, 0))
  const hadTabs = useRef(false)

  useEffect(() => {
    document.getElementById('boot')?.remove()
    connectAllHosts()
    const stopKeys = installKeybindingDispatcher()
    const stopFocus = watchWindowFocus(id)
    const stopWindow = installPaneWindow()
    // Closing the window closes its tabs, as a browser does (docs/specs/open-in-new-window.md); an unsaved file the
    // person keeps keeps the window open, and a window that closed is not reopened at the next start.
    const stopClose = isTauri()
      ? getCurrentWindow().onCloseRequested((event) => {
          if (!closeWindowTabs(id)) return event.preventDefault()
          removePaneWindow(id)
        })
      : null
    // Another window asks for a tab this one holds (a thread picked in the main window's sidebar).
    const unlistenShow = isTauri() ? listen<string>(SHOW_TAB_EVENT, (event) => showTab(event.payload)) : null
    const stopDrops = listenForWindowDrops()
    return () => {
      stopKeys()
      stopFocus()
      stopWindow()
      void stopClose?.then((stop) => stop())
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
          <PaneArea layoutKey={id} emptyHint={t('No tabs yet. Start one here, or find more under + in the tab bar.')} />
        </main>
      </div>
      <PointerDragLayer />
      <Toaster />
      <ChatLightbox />
      <WorkflowStartConfirmDialog />
      <UntitledDialogs />
      <ProjectDialogs />
    </TooltipProvider>
  )
}

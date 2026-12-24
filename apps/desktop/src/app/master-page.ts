// The Master's page (docs/specs/master/desktop.md#the-master-page): which of its chats the page shows, and
// opening it from any window. It reads the overlays and the windows, so it lives in this coordinator.

import { getAppOverlays, setMasterPage } from '@/stores/app-overlay-store'
import { showInMainWindow } from '@/lib/pane-window'
import { WINDOW_ROLE } from '@/lib/window-role'

/** The Master chat on screen, on its page; null while the page is closed. */
export function shownMasterChat(): string | null {
  return getAppOverlays().master
}

/** Shows a Master chat on the page, which only the main window has: another window brings that one forward. */
export function showMasterChat(sessionId: string): void {
  if (WINDOW_ROLE === 'main') setMasterPage(sessionId)
  else showInMainWindow(sessionId)
}

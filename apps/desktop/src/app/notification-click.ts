import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { onAction } from '@tauri-apps/plugin-notification'
import { getThread } from '@/features/threads'
import { focusWindowHolding } from '@/lib/pane-window'
import { bringForward } from '@/lib/window-forward'
import { closeSettings } from '@/stores/app-overlay-store'
import { selectSession } from '@/app/thread-navigation'

// A click on a desktop notification opens the app (docs/specs/notification-click.md): the window that has
// the notification's thread comes forward with it in front. One listener, in the main window, hears every click.

/** Goes in a notification's `extra`: the thread a click opens. */
export interface NotificationTarget extends Record<string, unknown> {
  threadId: string
}

export function installNotificationClicks(): void {
  if (!isTauri()) return
  void onAction(({ notification }) => void openFromNotification(notification?.extra?.threadId)).catch((error) => console.error('notification clicks:', error))
}

export async function openFromNotification(threadId: unknown): Promise<void> {
  const id = typeof threadId === 'string' && getThread(threadId) ? threadId : null
  if (id && focusWindowHolding(id)) return
  if (id) {
    closeSettings()
    selectSession(id)
  }
  await bringForward(getCurrentWindow())
}

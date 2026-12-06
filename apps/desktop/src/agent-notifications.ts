import { isTauri } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { allFolders, getState, isFloating } from './session-store'
import { onSessionTransition } from '@/app/thread-reactions'
import { getThread, getThreads, placeOfThread, type ThreadRecord } from '@/features/threads'
import { getSettings } from './stores/settings-store'
import { t } from '@/i18n/i18n'
import { parentThread, speaksToPerson } from './lib/child-threads'
import { frontTab } from '@/lib/front-tab'

// Like Orca's agent-hook-completion-notifications: a desktop notification when an agent finishes
// or asks for approval, unless the user is already looking at that session.

function isOnScreen(session: ThreadRecord): boolean {
  if (!document.hasFocus()) return false
  const state = getState()
  if (state.dashboardOpen) return false
  const { folderId } = placeOfThread(session)
  if (state.frontTabByKey[folderId] !== session.id) return false
  return isFloating(folderId) ? state.floating.open : frontTab().folderId === folderId
}

let permission: Promise<boolean> | null = null

/** Whether notifications may be shown; never in a browser preview, which has no Tauri to ask (the plugin calls into it). */
function ensurePermission(): Promise<boolean> {
  if (!isTauri()) return Promise.resolve(false)
  permission ??= isPermissionGranted().then(async (granted) => granted || (await requestPermission()) === 'granted')
  return permission
}

export function installAgentNotifications(): void {
  onSessionTransition(({ session, from, to }) => {
    const settings = getSettings()
    const finished = from === 'working' && (to === 'idle' || to === 'error')
    const wanted = (to === 'needs-you' && settings.notifyAgentNeedsYou) || (finished && settings.notifyAgentFinished)
    if (!settings.notificationsEnabled || !wanted) return
    // A helper is heard through the thread it works for: only its asks reach the person, once, named by that thread.
    if (!speaksToPerson(session, to, settings.notifyHelperThreads)) return
    const parent = settings.notifyHelperThreads ? null : parentThread(session, getThreads())
    if (settings.notifySuppressWhenFocused && isOnScreen(session)) return
    const folder = allFolders().find((w) => w.id === placeOfThread(session).folderId)?.name ?? t('folder')
    const title =
      to === 'needs-you'
        ? t('Claude needs you · {folder}', { folder })
        : to === 'error'
          ? t('Claude stopped with an error · {folder}', { folder })
          : t('Claude finished · {folder}', { folder })
    void ensurePermission().then((granted) => {
      if (granted) sendNotification({ title, body: parent ? t('{thread} · from {helper}', { thread: parent.title, helper: session.title }) : session.title })
    })
  })
}

/** The daemon resumed a usage-limited chat on its own; said even when the window is focused. */
export function notifyAutoResumed(sessionId: string): void {
  const session = getThread(sessionId)
  if (!session || !getSettings().notificationsEnabled) return
  const folder = allFolders().find((w) => w.id === placeOfThread(session).folderId)?.name ?? t('folder')
  void ensurePermission().then((granted) => {
    if (granted) sendNotification({ title: t('Usage limit reset: resumed · {folder}', { folder }), body: session.title })
  })
}

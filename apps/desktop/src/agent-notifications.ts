import { isTauri } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { allFolders, getState, isFloating } from './session-store'
import { onSessionTransition } from '@/app/thread-reactions'
import { getThread, getThreads, placeOfThread, type ThreadRecord } from '@/features/threads'
import { getSettings } from './stores/settings-store'
import { chatAgentLabel } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'
import { parentThread, speaksToPerson } from './lib/child-threads'
import { frontTab } from '@/lib/front-tab'
import { pageOverTabs } from '@/lib/app-pages'
import { shownMasterChat } from '@/app/master-page'
import type { NotificationTarget } from '@/app/notification-click'

// Like Orca's agent-hook-completion-notifications: a desktop notification when an agent finishes
// or asks for approval, unless the user is already looking at that session.

function isOnScreen(session: ThreadRecord): boolean {
  if (!document.hasFocus()) return false
  const state = getState()
  if (state.dashboardOpen) return false
  if (shownMasterChat() === session.id) return true
  const { folderId } = placeOfThread(session)
  if (state.frontTabByKey[folderId] !== session.id) return false
  return isFloating(folderId) ? state.floating.open : !pageOverTabs() && frontTab().folderId === folderId
}

let permission: Promise<boolean> | null = null

/** Whether notifications may be shown; never in a browser preview, which has no Tauri to ask (the plugin calls into it). */
function ensurePermission(): Promise<boolean> {
  if (!isTauri()) return Promise.resolve(false)
  permission ??= isPermissionGranted().then(async (granted) => granted || (await requestPermission()) === 'granted')
  return permission
}

/** A notification's title, named by the thread's own agent: a Codex or ACP thread is not Claude's. */
export function notificationTitle(agent: string, event: 'needs-you' | 'error' | 'finished', folder: string): string {
  const name = chatAgentLabel(agent)
  if (event === 'needs-you') return t('{agent} needs you · {folder}', { agent: name, folder })
  if (event === 'error') return t('{agent} stopped with an error · {folder}', { agent: name, folder })
  return t('{agent} finished · {folder}', { agent: name, folder })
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
    const title = notificationTitle(session.agent, to === 'needs-you' ? 'needs-you' : to === 'error' ? 'error' : 'finished', folder)
    void ensurePermission().then((granted) => {
      if (!granted) return
      const extra: NotificationTarget = { threadId: (parent ?? session).id }
      sendNotification({ title, extra, body: parent ? t('{thread} · from {helper}', { thread: parent.title, helper: session.title }) : session.title })
    })
  })
}

/** The daemon resumed a usage-limited chat on its own; said even when the window is focused. */
export function notifyAutoResumed(sessionId: string): void {
  const session = getThread(sessionId)
  if (!session || !getSettings().notificationsEnabled) return
  const folder = allFolders().find((w) => w.id === placeOfThread(session).folderId)?.name ?? t('folder')
  void ensurePermission().then((granted) => {
    const extra: NotificationTarget = { threadId: sessionId }
    if (granted) sendNotification({ title: t('Usage limit reset: resumed · {folder}', { folder }), body: session.title, extra })
  })
}

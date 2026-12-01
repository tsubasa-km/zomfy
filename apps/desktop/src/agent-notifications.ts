import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { allWorkspaces, getState, isFloating, onSessionTransition, type Session } from './session-store'
import { getSettings } from './stores/settings-store'
import { t } from '@/i18n/i18n'
import { parentThread, speaksToPerson } from './lib/child-threads'

// Like Orca's agent-hook-completion-notifications: a desktop notification when an agent finishes
// or asks for approval, unless the user is already looking at that session.

function isOnScreen(session: Session): boolean {
  if (!document.hasFocus()) return false
  const state = getState()
  if (state.dashboardOpen) return false
  if (state.activeSessionByWorkspace[session.workspaceId] !== session.id) return false
  return isFloating(session.workspaceId) ? state.floating.open : state.activeWorkspaceId === session.workspaceId
}

let permission: Promise<boolean> | null = null

function ensurePermission(): Promise<boolean> {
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
    const parent = settings.notifyHelperThreads ? null : parentThread(session, getState().sessions)
    if (settings.notifySuppressWhenFocused && isOnScreen(session)) return
    const workspace = allWorkspaces().find((w) => w.id === session.workspaceId)?.name ?? t('workspace')
    const title =
      to === 'needs-you'
        ? t('Claude needs you · {workspace}', { workspace })
        : to === 'error'
          ? t('Claude stopped with an error · {workspace}', { workspace })
          : t('Claude finished · {workspace}', { workspace })
    void ensurePermission().then((granted) => {
      if (granted) sendNotification({ title, body: parent ? t('{thread} · from {helper}', { thread: parent.title, helper: session.title }) : session.title })
    })
  })
}

/** The daemon resumed a usage-limited chat on its own; said even when the window is focused. */
export function notifyAutoResumed(sessionId: string): void {
  const session = getState().sessions.find((s) => s.id === sessionId)
  if (!session || !getSettings().notificationsEnabled) return
  const workspace = allWorkspaces().find((w) => w.id === session.workspaceId)?.name ?? t('workspace')
  void ensurePermission().then((granted) => {
    if (granted) sendNotification({ title: t('Usage limit reset: resumed · {workspace}', { workspace }), body: session.title })
  })
}

/** A workflow run stopped because a step's agent hit its usage limit (docs/specs/workflow-usage-limits.md). */
export function notifyWorkflowUsageLimitStop(workflowName: string, reason: string): void {
  if (!getSettings().notificationsEnabled) return
  void ensurePermission().then((granted) => {
    if (granted) sendNotification({ title: t('Workflow stopped at a usage limit · {name}', { name: workflowName }), body: reason })
  })
}

// Push on Android with expo-notifications (docs/specs/mobile/push.md#on-the-phone): the two channels,
// the permission, the Expo push token (which needs the person's Firebase project in the build, so
// until then it fails and the state says why), a tap opening its chat, and a newer notification of
// a chat replacing the older one. The web build has no push.

import Constants from 'expo-constants'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { Platform } from 'react-native'
import { aboutChat, replacedByNewer, routeOfPush, type ShownNotification } from '../lib/push'
import { app } from './app-model'
import { t } from './i18n'

let started = false

const shown = async (): Promise<ShownNotification[]> =>
  (await Notifications.getPresentedNotificationsAsync()).map((n) => ({ id: n.request.identifier, data: n.request.content.data, date: n.date }))

function open(data: unknown): void {
  const route = routeOfPush(data, app.hosts.get().map((h) => h.hostId))
  if (route) router.push({ pathname: '/chat/[hostId]/[sessionId]', params: route })
}

/** Once, after the app model is ready. */
export async function startPush(): Promise<void> {
  if (started || Platform.OS === 'web') return
  started = true
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false })
  })
  // A tap opens the chat, whether the app was running or the tap started it.
  Notifications.addNotificationResponseReceivedListener((response) => open(response.notification.request.content.data))
  const last = await Notifications.getLastNotificationResponseAsync().catch(() => null)
  if (last) open(last.notification.request.content.data)
  // Expo has no tag that replaces: a newer push of a chat clears the older one it shows.
  Notifications.addNotificationReceivedListener((notification) => {
    const tag = (notification.request.content.data as { tag?: unknown } | null)?.tag
    if (typeof tag !== 'string') return
    void shown()
      .then((list) => Promise.all(replacedByNewer(list, tag).map((id) => Notifications.dismissNotificationAsync(id))))
      .catch(() => undefined)
  })

  try {
    await Notifications.setNotificationChannelAsync('approvals', { name: t('Approvals and questions'), importance: Notifications.AndroidImportance.HIGH })
    await Notifications.setNotificationChannelAsync('activity', { name: t('Activity'), importance: Notifications.AndroidImportance.DEFAULT })
    const permission = await Notifications.requestPermissionsAsync()
    if (!permission.granted) return app.setPush({ status: 'denied', token: null, error: null })
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
    app.setPush({ status: 'ready', token: data, error: null })
  } catch (error) {
    // Most often: the build has no Firebase configuration (google-services.json) yet.
    app.setPush({ status: 'unavailable', token: null, error: error instanceof Error ? error.message : String(error) })
  }
}

/** Opening a chat clears the notifications about it. */
export function clearChatNotifications(hostId: string, sessionId: string): void {
  if (Platform.OS === 'web') return
  void shown()
    .then((list) => Promise.all(aboutChat(list, hostId, sessionId).map((id) => Notifications.dismissNotificationAsync(id))))
    .catch(() => undefined)
}

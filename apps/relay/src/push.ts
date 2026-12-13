// Posts a host's push to Expo's push service (docs/specs/mobile/push.md#sending-relay). The Hub reads
// only what Expo needs: the token, the short title and body the daemon wrote, what to open, and the
// Android channel. With the optional EXPO_ACCESS_TOKEN secret set, the request carries it as Bearer.
// An error Expo names for the token comes back to the host as `push-result`.

import type { z } from 'zod'
import type { pushResultSchema, pushSchema } from './contract'
import type { Env } from './env'
import { sourceFetch } from './sources/common'

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'

type Push = z.infer<typeof pushSchema>
type PushError = z.infer<typeof pushResultSchema>['error']

/** The message Expo is sent: the tag rides in `data`, since Expo has no field that replaces an older one. */
export function expoMessage(push: Push): Record<string, unknown> {
  return {
    to: push.token,
    title: push.title,
    body: push.body,
    data: { ...push.data, tag: push.tag },
    channelId: push.channel,
    priority: push.channel === 'approvals' ? 'high' : 'default',
    sound: push.channel === 'approvals' ? 'default' : null
  }
}

const KNOWN: readonly PushError[] = ['DeviceNotRegistered', 'InvalidCredentials', 'MessageTooBig', 'MessageRateExceeded']

/** Sends one push; resolves to the error to report, or null when Expo took it. */
export async function sendExpoPush(env: Pick<Env, 'EXPO_ACCESS_TOKEN' | 'SOURCES_TRANSPORT'>, push: Push): Promise<PushError | null> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  const accessToken = env.EXPO_ACCESS_TOKEN?.trim()
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  let response: Response
  try {
    response = await sourceFetch(env as Env)(new Request(EXPO_PUSH_URL, { method: 'POST', headers, body: JSON.stringify([expoMessage(push)]) }))
  } catch {
    return 'failed'
  }
  const body = (await response.json().catch(() => null)) as { data?: Array<{ status?: string; details?: { error?: string } }>; errors?: Array<{ code?: string }> } | null
  if (!response.ok) {
    const code = body?.errors?.[0]?.code
    return response.status === 401 || code === 'UNAUTHORIZED' ? 'InvalidCredentials' : 'failed'
  }
  const ticket = body?.data?.[0]
  if (ticket?.status === 'ok') return null
  const error = ticket?.details?.error
  return KNOWN.find((known) => known === error) ?? 'failed'
}

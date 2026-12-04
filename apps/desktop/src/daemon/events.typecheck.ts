// Type-level guard for rule R11 (docs/refactor/rules.md), run by `bun run typecheck`: the bus accepts
// only known events, their own payloads, and handlers typed by the event map. Never imported.

import { HARNESS_NOTIFICATIONS } from '@zomfy/protocol'
import { on, publish } from './events'

// Known events with their payloads compile.
on(HARNESS_NOTIFICATIONS.sessionsChanged, ({ hostId, sessions }) => [hostId.length, sessions.length])
publish('permission/orphaned', { requestId: 'r' })

// @ts-expect-error an unknown event name
on('session/updated', () => undefined)

// @ts-expect-error a payload of another event
publish('permission/orphaned', { hostId: 'local', sessions: [] })

// @ts-expect-error a handler typed for another payload
on('permission/settled', (payload: { notAField: number }) => payload.notAField)

// @ts-expect-error a handler that takes its payload as any: it would accept every shape
on('permission/settled', (payload: any) => payload)

// @ts-expect-error a handler that takes its payload as unknown
on('permission/settled', (payload: unknown) => payload)

// @ts-expect-error a string that is not an event name
publish('anything' as string, {})

export {}

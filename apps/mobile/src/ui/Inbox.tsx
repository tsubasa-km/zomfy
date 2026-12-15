// The Inbox on the phone (docs/specs/mobile/catch-up-2026-12.md, change 12; the desktop's To do list,
// docs/specs/next-steps-card.md): its open items under the threads on Now, a ring that checks an item
// off and a tap on the words that opens the chat it links; and on a Next steps action, a mark that
// adds it to the list (a list with a plus), turning to a green checked list once it is there.

import { createContext, useContext, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import type { TodoItem } from '@zomfy/protocol'
import { inTodos, type InboxEntry } from '../lib/inbox'
import { app } from './app-model'
import { styles as shared } from './components'
import { t } from './i18n'
import { colors, space } from './theme'

function InboxRow({ entry, hostName, stale }: { entry: InboxEntry; hostName: string | null; /** As last seen: its host is not connected (offline reading). */ stale: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const { todo, opens } = entry
  const toggle = () => {
    setError(null)
    app.setTodoDone(entry.hostId, todo.id, !todo.done).catch((e: unknown) => setError(e instanceof Error ? t(e.message) : String(e)))
  }
  return (
    <View style={[shared.row, { minHeight: 44, paddingVertical: space.xs, gap: space.sm }, stale && { opacity: 0.5 }]} testID={`inbox-${entry.key}`}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: todo.done }}
        accessibilityLabel={todo.text}
        testID={`inbox-check-${todo.id}`}
        hitSlop={10}
        onPress={toggle}
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          borderWidth: 2,
          borderColor: todo.done ? colors.success : colors.muted,
          backgroundColor: todo.done ? colors.success : 'transparent',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        {todo.done ? <Text style={{ color: colors.accentText, fontSize: 12, fontWeight: '800', lineHeight: 14 }}>✓</Text> : null}
      </Pressable>
      <Pressable
        accessibilityRole={opens ? 'link' : undefined}
        testID={`inbox-open-${todo.id}`}
        disabled={!opens}
        onPress={() => opens && router.push({ pathname: '/chat/[hostId]/[sessionId]', params: opens })}
        style={({ pressed }) => [{ flex: 1 }, pressed && { opacity: 0.6 }]}
      >
        <Text style={[shared.text, todo.done && { color: colors.muted, textDecorationLine: 'line-through' }]} numberOfLines={2}>
          {todo.text}
          {opens ? <Text style={{ color: colors.accent }}>{'  ›'}</Text> : null}
        </Text>
        {error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text> : null}
      </Pressable>
      {hostName ? <Text style={{ color: colors.muted, fontSize: 12, maxWidth: 96 }}>{hostName}</Text> : null}
    </View>
  )
}

/** Below the threads on Now, set apart by a rule as the groups above are; nothing while the list is empty. */
export function InboxList({
  entries,
  hostName,
  connected
}: {
  entries: readonly InboxEntry[]
  hostName: (hostId: string) => string | null
  connected: (hostId: string) => boolean
}) {
  if (entries.length === 0) return null
  return (
    <View testID="inbox" accessibilityLabel={t('Inbox')} style={{ marginTop: space.md, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
      {entries.map((entry) => (
        <InboxRow key={entry.key} entry={entry} hostName={hostName(entry.hostId)} stale={!connected(entry.hostId)} />
      ))}
    </View>
  )
}

/** What a chat's Next steps card needs to add an action to its host's To do list. */
export interface AddToInbox {
  todos: readonly TodoItem[] | null
  add: (text: string) => Promise<void>
}

export const AddToInboxContext = createContext<AddToInbox | null>(null)

/** The mark beside a Next steps action: adds it, or shows it is in the list already (open or done). */
export function AddToInboxButton({ text }: { text: string }) {
  const inbox = useContext(AddToInboxContext)
  const [adding, setAdding] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!inbox) return null
  const added = inTodos(inbox.todos, text)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={added ? t('In Inbox') : t('Add to Inbox')}
      accessibilityState={{ disabled: added || adding }}
      testID={added ? 'next-steps-in-inbox' : 'next-steps-add-to-inbox'}
      disabled={added || adding}
      hitSlop={10}
      onPress={() => {
        setAdding(true)
        setFailed(false)
        inbox
          .add(text)
          .catch(() => setFailed(true))
          .finally(() => setAdding(false))
      }}
      style={({ pressed }) => [{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}
    >
      <ListMark added={added} failed={failed} dim={adding} />
    </Pressable>
  )
}

/** Three lines, the last one shorter: with a plus to add, a check once in the list; red after a failed add. */
function ListMark({ added, failed, dim }: { added: boolean; failed: boolean; dim: boolean }) {
  const color = failed ? colors.danger : added ? colors.success : colors.muted
  const line = (width: number) => <View style={{ width, height: 2, borderRadius: 1, backgroundColor: color }} />
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, opacity: dim ? 0.4 : 1 }}>
      <View style={{ gap: 3 }}>
        {line(10)}
        {line(10)}
        {line(6)}
      </View>
      <Text style={{ color, fontSize: added ? 10 : 12, fontWeight: '800', lineHeight: 12, marginBottom: -2 }}>{added ? '✓' : '+'}</Text>
    </View>
  )
}

// Now (docs/specs/mobile/catch-up-2026-12.md, change 1): everything that needs the person across
// hosts, most urgent first (src/lib/now-list.ts). An ask sits under its thread's row and is answered
// in place; a row opens its chat. The groups are told apart by space and their marks, not headings;
// working threads are quieter. A host that is not connected shows as a dot in the header. The Inbox's
// open To do items follow the threads (change 12).

import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, Stack } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { SessionInfo } from '@zomfy/protocol'
import type { NowItem } from '../src/lib/now-list'
import { AskCard } from '../src/ui/AskCard'
import { app } from '../src/ui/app-model'
import { Button, Empty, PhaseDot, styles, TabBar } from '../src/ui/components'
import { ScreenMark } from '../src/ui/ComputerUse'
import { resumeValue } from '../src/lib/usage-limit'
import { useAllConnectionStates, useInbox, useNowList, useObservable } from '../src/ui/hooks'
import { InboxList } from '../src/ui/Inbox'
import { t } from '../src/ui/i18n'
import { ProjectMark } from '../src/ui/ProjectMark'
import { colors, space } from '../src/ui/theme'

const openChat = (hostId: string, sessionId: string) =>
  router.push({ pathname: '/chat/[hostId]/[sessionId]', params: { hostId, sessionId } })

function ThreadRow({ item, hostName, stale }: { item: NowItem; hostName: string | null; /** As last seen: its host is not connected (offline reading). */ stale: boolean }) {
  const session: SessionInfo | null = item.session
  const quiet = item.group === 'working'
  const title = session?.title || t('Untitled chat')
  // When the daemon resumes a usage-limited chat (change 11).
  const resumes = session ? resumeValue(session) : null
  return (
    <Pressable
      accessibilityRole="button"
      testID={`now-${item.key}`}
      disabled={!session}
      onPress={() => session && openChat(item.hostId, session.id)}
      style={({ pressed }) => [styles.row, local.row, quiet && local.quiet, stale && local.stale, pressed && { opacity: 0.6 }]}
    >
      <View style={local.mark}>{session ? <PhaseDot info={session} /> : null}</View>
      <ProjectMark hostId={item.hostId} project={item.project} size={quiet ? 16 : 20} />
      <Text style={[styles.text, { flex: 1 }, quiet && styles.muted, item.kind === 'thread' && item.unseen && local.unseen]} numberOfLines={1}>
        {title}
      </Text>
      <ScreenMark info={session} />
      {resumes ? (
        <Text style={local.host} accessibilityLabel={t('Resumes at {time}', { time: resumes })} testID={`resumes-${item.key}`}>
          {resumes}
        </Text>
      ) : null}
      {hostName ? <Text style={local.host}>{hostName}</Text> : null}
    </Pressable>
  )
}

function OfflineMark() {
  const states = useAllConnectionStates()
  const all = [...states.values()]
  const offline = all.some((s) => s.status === 'offline' || s.status === 'unpaired' || s.status === 'stopped')
  const connecting = !offline && all.some((s) => s.status === 'connecting')
  if (!offline && !connecting) return null
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={offline ? t('A host is offline') : t('Connecting…')}
      testID="now-offline"
      hitSlop={12}
      style={{ paddingHorizontal: space.md }}
      onPress={() => router.replace('/settings')}
    >
      <View style={[styles.dot, { width: 12, height: 12, borderRadius: 6, backgroundColor: offline ? colors.danger : colors.warning }]} />
    </Pressable>
  )
}

export default function NowScreen() {
  const hosts = useObservable(app.hosts)
  const states = useAllConnectionStates()
  const items = useNowList()
  const inbox = useInbox()
  const hostName = (hostId: string): string | null => (hosts.length > 1 ? (hosts.find((h) => h.hostId === hostId)?.hostName ?? hostId) : null)
  const loaded = [...states.values()].some((s) => s.harness)

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ headerRight: () => <OfflineMark /> }} />
      <ScrollView contentContainerStyle={[styles.scroll, { gap: 0 }]}>
        {hosts.length === 0 ? (
          <Empty title={t('No hosts yet')} body={t('Open Zomfy on your computer, go to Settings → Devices → Pair a phone, and scan the QR code.')}>
            <Button label={t('Pair a host')} kind="primary" onPress={() => router.push('/pair')} />
          </Empty>
        ) : items.length === 0 ? (
          <Empty title={loaded ? t('Nothing needs you') : t('Waiting for the host')} />
        ) : (
          items.map((item, index) => {
            const before = index > 0 ? items[index - 1]! : null
            const newGroup = before !== null && before.group !== item.group
            // A second ask of the same thread goes under the first one's row.
            const sameThread = before?.kind === 'ask' && item.kind === 'ask' && before.hostId === item.hostId && before.ask.sessionId === item.ask.sessionId
            return (
              <View key={item.key} style={newGroup ? local.groupStart : undefined}>
                {sameThread ? null : <ThreadRow item={item} hostName={hostName(item.hostId)} stale={states.get(item.hostId)?.status !== 'connected'} />}
                {item.kind === 'ask' ? (
                  <View style={local.ask}>
                    <AskCard ask={item.ask} />
                  </View>
                ) : null}
              </View>
            )
          })
        )}
        <InboxList entries={inbox} hostName={hostName} connected={(hostId) => states.get(hostId)?.status === 'connected'} />
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  )
}

const local = {
  row: { minHeight: 48, paddingVertical: space.sm },
  quiet: { minHeight: 36, paddingVertical: space.xs },
  stale: { opacity: 0.5 },
  mark: { width: 16, alignItems: 'center' as const },
  unseen: { fontWeight: '600' as const },
  host: { color: colors.muted, fontSize: 12, maxWidth: 96 },
  ask: { marginBottom: space.md },
  groupStart: { marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.border }
}

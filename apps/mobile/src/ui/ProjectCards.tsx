// The Projects tab's cards (src/lib/project-cards.ts), for every host or one: a header with the
// project's mark and name (the host's name too when there are several hosts) that folds the card,
// showing its most pressing mark while folded; rows with their state mark, a worktree suffix and the
// helpers under them; a long press opens the thread's sheet. The Master and the Archived shelf come after.

import { useMemo, useRef, useState, type ComponentRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import type { Master } from '@zomfy/protocol'
import { archivedNodes, cardNamed, projectCards, type ProjectCard, type ThreadNode } from '../lib/project-cards'
import { canOpen, masterConversation } from '../lib/master'
import type { HostConnectionState } from '../lib/host-connection'
import { projectLabel } from '../lib/host-tree'
import { phaseValue } from '../lib/turn-phase'
import { resumeValue } from '../lib/usage-limit'
import { app } from './app-model'
import { Button, Empty, MasterAvatar, PhaseDot, styles as shared } from './components'
import { ScreenMark } from './ComputerUse'
import { useAllConnectionStates, useNow, useObservable } from './hooks'
import { HostStatus } from './HostStatus'
import { t } from './i18n'
import { ProjectMark } from './ProjectMark'
import { colors, space } from './theme'
import { ThreadSheet, type SheetTarget } from './ThreadSheet'

const openChat = (hostId: string, sessionId: string) => router.push({ pathname: '/chat/[hostId]/[sessionId]', params: { hostId, sessionId } })

/**
 * The host's Master: a press opens the person's one conversation with it, made on the host when there
 * is none (docs/specs/master/overview.md#one-conversation). The conversation's state shows as its dot;
 * a paused Master is faded.
 */
function MasterRow({ hostId, hostName, master, state }: { hostId: string; hostName: string | null; master: Master; state: HostConnectionState }) {
  const [opening, setOpening] = useState(false)
  const conversation = master.conversationId ? state.sessions.find((s) => s.id === master.conversationId) : undefined
  const enabled = canOpen(master, state.scopes) && state.status === 'connected'
  const open = async () => {
    const connection = app.connection(hostId)
    if (!connection || opening) return
    setOpening(true)
    try {
      const sessionId = await masterConversation(connection, master, state.scopes)
      if (sessionId) openChat(hostId, sessionId)
    } finally {
      setOpening(false)
    }
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled, busy: opening }}
      testID="host-master"
      disabled={!enabled}
      style={({ pressed }) => [shared.card, shared.row, (pressed || opening) && { opacity: 0.6 }, master.paused && { opacity: 0.45 }]}
      onPress={() => void open()}
    >
      <MasterAvatar master={master} size={24} />
      <Text style={[shared.text, { flex: 1, fontWeight: '600' }]} numberOfLines={1}>
        {master.name}
      </Text>
      {hostName ? <Text style={local.host}>{hostName}</Text> : null}
      {conversation ? <PhaseDot info={conversation} /> : null}
    </Pressable>
  )
}

function ThreadRow({ node, onLongPress }: { node: ThreadNode; onLongPress: (target: SheetTarget) => void }) {
  // A wake-up's time, else when the daemon resumes the chat after its usage limit (change 11).
  const wakes = phaseValue(node.chat)
  const resumes = wakes ? null : resumeValue(node.chat)
  const value = wakes ?? resumes
  return (
    <>
      <Pressable
        accessibilityRole="button"
        testID={`thread-${node.chat.id}`}
        onPress={() => openChat(node.hostId, node.chat.id)}
        onLongPress={() => onLongPress({ hostId: node.hostId, chat: node.chat })}
        style={({ pressed }) => [shared.row, local.row, pressed && { opacity: 0.6 }]}
      >
        <View style={local.mark}>
          <PhaseDot info={node.chat} lifted={node.phase} />
        </View>
        <Text style={[shared.text, { flex: 1 }]} numberOfLines={1}>
          {node.chat.title || t('Untitled chat')}
          {node.suffix ? <Text style={local.suffix}>{`  ${node.suffix}`}</Text> : null}
        </Text>
        <ScreenMark info={node.chat} />
        {node.chat.pinnedAt ? <Text style={local.pin} accessibilityLabel={t('Pinned')}>⚲</Text> : null}
        {value ? (
          <Text style={local.value} accessibilityLabel={resumes ? t('Resumes at {time}', { time: resumes }) : undefined} testID={resumes ? `resumes-${node.chat.id}` : undefined}>
            {value}
          </Text>
        ) : null}
      </Pressable>
      {node.children.map((child) => (
        <Pressable
          key={child.id}
          accessibilityRole="button"
          onPress={() => openChat(node.hostId, child.id)}
          onLongPress={() => onLongPress({ hostId: node.hostId, chat: child })}
          style={({ pressed }) => [shared.row, local.child, pressed && { opacity: 0.6 }]}
        >
          <View style={local.mark}>
            <PhaseDot info={child} />
          </View>
          <Text style={[shared.muted, { flex: 1 }]} numberOfLines={1}>
            {child.title || t('Untitled chat')}
          </Text>
          <ScreenMark info={child} />
        </Pressable>
      ))}
    </>
  )
}

function Card({
  card,
  hostName,
  folded,
  focused,
  onFold,
  onLongPress,
  onLayoutY,
  stale
}: {
  card: ProjectCard
  /** As last seen: its host is not connected (offline reading, change 13). */
  stale: boolean
  hostName: string | null
  folded: boolean
  /** Opened from a #project link: outlined in the accent colour. */
  focused: boolean
  onFold: () => void
  onLongPress: (target: SheetTarget) => void
  onLayoutY: (y: number) => void
}) {
  const name = card.project ? projectLabel(card.project) : t('No project')
  return (
    <View style={[shared.card, local.card, focused && local.focused, stale && { opacity: 0.5 }]} onLayout={(e) => onLayoutY(e.nativeEvent.layout.y)} testID={focused ? 'card-focused' : undefined}>
      <View style={shared.row}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: !folded }} testID={`card-${card.key}`} onPress={onFold} style={[shared.row, local.header, { flex: 1 }]}>
          <ProjectMark hostId={card.hostId} project={card.project} size={22} />
          <Text style={[shared.text, local.name]} numberOfLines={1}>
            {name}
          </Text>
          {hostName ? <Text style={local.host}>{hostName}</Text> : null}
          {folded && card.mark ? <PhaseDot info={card.mark.chat} lifted={card.mark.phase} /> : null}
          <Text style={shared.muted}>{folded ? '▸' : '▾'}</Text>
        </Pressable>
        {card.project ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('New thread')}
            testID={`new-thread-${card.key}`}
            hitSlop={8}
            onPress={() => router.push({ pathname: '/new-thread', params: { hostId: card.hostId, projectId: card.project!.id } })}
            style={({ pressed }) => [local.add, pressed && { opacity: 0.6 }]}
          >
            <Text style={local.addText}>+</Text>
          </Pressable>
        ) : null}
      </View>
      {folded ? null : card.nodes.map((node) => <ThreadRow key={node.chat.id} node={node} onLongPress={onLongPress} />)}
    </View>
  )
}

export function ProjectCards({ hostIds, focus }: { hostIds?: readonly string[]; /** `<hostId>/<project name>`: that card, open and in view. */ focus?: string }) {
  const hosts = useObservable(app.hosts)
  const states = useAllConnectionStates()
  const minute = useNow(60_000)
  const shownHosts = hosts.filter((h) => !hostIds || hostIds.includes(h.hostId))
  const input = useMemo(
    () => shownHosts.map((h) => ({ hostId: h.hostId, harness: states.get(h.hostId)?.harness ?? null, sessions: states.get(h.hostId)?.sessions ?? [] })),
    [shownHosts.map((h) => h.hostId).join(), states] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const cards = useMemo(() => projectCards(input, minute), [input, minute])
  const archived = useMemo(() => archivedNodes(input, minute), [input, minute])
  // A card with threads starts open, an empty one folded; the person's taps override that.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const [shelfOpen, setShelfOpen] = useState(false)
  const [sheet, setSheet] = useState<SheetTarget | null>(null)
  const several = hosts.length > 1
  const hostName = (hostId: string) => (several ? (hosts.find((h) => h.hostId === hostId)?.hostName ?? null) : null)
  const toggle = (key: string) => setToggled((now) => (now.has(key) ? new Set([...now].filter((k) => k !== key)) : new Set([...now, key])))
  const focusedKey = focus ? (cards.find((card) => cardNamed(card, focus))?.key ?? null) : null
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const scrolled = useRef(false)
  const offline = shownHosts.filter((h) => states.get(h.hostId)?.status !== 'connected')
  const masters = shownHosts.flatMap((h) => {
    const state = states.get(h.hostId)
    return state?.scopes.includes('master:read') && state.master ? [{ host: h, master: state.master, state }] : []
  })

  return (
    <>
      <ScrollView ref={scroll} contentContainerStyle={shared.scroll}>
        {shownHosts.length === 0 ? (
          <Empty title={t('No hosts yet')}>
            <Button label={t('Pair a host')} kind="primary" onPress={() => router.push('/pair')} />
          </Empty>
        ) : null}
        {offline.map((host) => (
          <HostStatus key={host.hostId} host={host} />
        ))}
        {cards.map((card) => (
          <Card
            key={card.key}
            card={card}
            hostName={hostName(card.hostId)}
            folded={card.key === focusedKey ? toggled.has(card.key) : (card.nodes.length === 0) !== toggled.has(card.key)}
            focused={card.key === focusedKey}
            stale={states.get(card.hostId)?.status !== 'connected'}
            onFold={() => toggle(card.key)}
            onLongPress={setSheet}
            onLayoutY={(y) => {
              if (card.key !== focusedKey || scrolled.current) return
              scrolled.current = true
              scroll.current?.scrollTo({ y: Math.max(0, y - space.md), animated: false })
            }}
          />
        ))}
        {masters.map(({ host, master, state }) => (
          <MasterRow key={host.hostId} hostId={host.hostId} hostName={several ? host.hostName : null} master={master} state={state} />
        ))}
        {archived.length > 0 ? (
          <View style={[shared.card, local.card]}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: shelfOpen }} testID="archived-shelf" onPress={() => setShelfOpen(!shelfOpen)} style={[shared.row, local.header]}>
              <Text style={[shared.muted, local.name]}>{t('Archived')}</Text>
              <Text style={shared.muted}>{archived.length}</Text>
              <Text style={shared.muted}>{shelfOpen ? '▾' : '▸'}</Text>
            </Pressable>
            {shelfOpen ? archived.map((node) => <ThreadRow key={`${node.hostId}/${node.chat.id}`} node={node} onLongPress={setSheet} />) : null}
          </View>
        ) : null}
      </ScrollView>
      <ThreadSheet target={sheet} onClose={() => setSheet(null)} />
    </>
  )
}

const local = StyleSheet.create({
  card: { gap: 0, paddingVertical: space.xs },
  focused: { borderColor: colors.accent, borderWidth: 2 },
  add: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: colors.border },
  addText: { color: colors.accent, fontSize: 20, fontWeight: '600', lineHeight: 22 },
  header: { minHeight: 44 },
  name: { flex: 1, fontWeight: '600' },
  host: { color: colors.muted, fontSize: 12, maxWidth: 96 },
  row: { minHeight: 44, paddingVertical: space.xs },
  child: { minHeight: 36, paddingLeft: space.lg },
  mark: { width: 18, alignItems: 'center' },
  suffix: { color: colors.muted, fontSize: 12 },
  pin: { color: colors.muted, fontSize: 14 },
  value: { color: colors.muted, fontSize: 12 }
})

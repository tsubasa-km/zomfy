// Chat: the transcript (live), this chat's approval and question cards docked above the composer
// (src/ui/AskDock.tsx), and the composer with Send, and Stop while a turn runs. After a reconnect the transcript is loaded again. A message
// written while the host is unreachable is queued: it shows as a chip that can be removed, and is
// sent in order when the host is back. The draft survives a restart.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent
} from 'react-native'
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { HARNESS_METHODS, type ChatModel, type SessionInfo } from '@zomfy/protocol'
import { afterScroll, startFollowing } from '../../../src/lib/follow-bottom'
import { shownItems, type ShownItem } from '../../../src/lib/transcript'
import { composerActions, givenBack, isBusy, isStopping, shownStatus } from '../../../src/lib/turn-control'
import { needsMarkSeen, workingLine } from '../../../src/lib/turn-phase'
import { liveRunsOf } from '../../../src/lib/workflow-runs'
import { MentionContext, type MentionActions } from '../../../src/ui/Markdown'
import { RunChip, RunSheet } from '../../../src/ui/RunSheet'
import { app } from '../../../src/ui/app-model'
import { AskDock } from '../../../src/ui/AskDock'
import { ChatOptionsSheet, ModelChip } from '../../../src/ui/ChatOptions'
import { ComputerUseBar, ScreenMark } from '../../../src/ui/ComputerUse'
import { UsageLimitBar } from '../../../src/ui/UsageLimitBar'
import { AddToInboxContext, type AddToInbox } from '../../../src/ui/Inbox'
import { chatLink } from '../../../src/lib/inbox'
import { Button, connectionLabel, PhaseDot, phaseLabel, styles } from '../../../src/ui/components'
import { useAsks, useChatSession, useConnection, useConnectionState, useNow, useObservable } from '../../../src/ui/hooks'
import { t } from '../../../src/ui/i18n'
import { clearChatNotifications } from '../../../src/ui/push-setup'
import { FollowUpContext, TranscriptItemView } from '../../../src/ui/TranscriptItemView'
import { colors, phaseColors, space } from '../../../src/ui/theme'

const PAST_THE_END = 10_000_000

/**
 * The end of the chat while it is not the person's turn: a spinner with the turn's elapsed time, or
 * the background mark with what runs (its first task, else when it wakes).
 */
function WorkingLine({ info }: { info: SessionInfo }) {
  const now = useNow()
  const line = workingLine(info, now)
  if (!line) return null
  return (
    <View style={[styles.row, { paddingVertical: space.xs }]} accessibilityLabel={phaseLabel(info) ?? undefined} testID="chat-working">
      {line.kind === 'working' ? <ActivityIndicator size="small" color={phaseColors.working} /> : <PhaseDot info={info} />}
      <Text style={styles.muted} numberOfLines={1}>
        {line.kind === 'working'
          ? (line.elapsed ?? '')
          : (line.task ?? (line.wakesAt !== null ? new Date(line.wakesAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : ''))}
      </Text>
    </View>
  )
}

export default function ChatScreen() {
  const { hostId, sessionId } = useLocalSearchParams<{ hostId: string; sessionId: string }>()
  const connection = useConnection(hostId)
  const state = useConnectionState(connection)
  const { state: transcript } = useChatSession(connection, sessionId)
  const asks = useAsks()
  const mine = useMemo(() => asks.filter((a) => a.hostId === hostId && a.sessionId === sessionId), [asks, hostId, sessionId])
  const reported = state?.sessions.find((s) => s.id === sessionId)
  // The chat as shown: working while a prompt this phone sent is on its way (docs/specs/reliable-stop.md).
  const turns = useObservable(app.turns)
  const local = hostId && sessionId ? turns.get(`${hostId}/${sessionId}`) : undefined
  const info = useMemo(() => (reported ? { ...reported, status: shownStatus(reported.status, local) ?? reported.status } : undefined), [reported, local])
  const [draft, setDraftState] = useState(() => (hostId && sessionId ? app.queue.draft(hostId, sessionId) : ''))
  const [sendError, setSendError] = useState<string | null>(null)
  const list = useRef<FlatList<ShownItem>>(null)
  const queueState = useObservable(app.queue.state)
  const queued = useMemo(() => queueState.queue.filter((p) => p.hostId === hostId && p.sessionId === sessionId), [queueState, hostId, sessionId])
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const connected = state?.status === 'connected'
  const busy = isBusy(info?.status)
  const now = useNow()
  const stopping = isStopping(local, now)

  // Showing the chat is reading it: its host hears so, for Your turn → Quiet, each time a turn hands
  // it back while it is in front (docs/specs/turn-taking-states.md).
  useFocusEffect(
    useCallback(() => {
      if (connected && info && sessionId && needsMarkSeen(info)) {
        connection?.request(HARNESS_METHODS.sessionMarkSeen, { sessionId }).catch(() => undefined)
      }
    }, [connected, connection, sessionId, info?.yourTurnSince, info?.seenAt]) // eslint-disable-line react-hooks/exhaustive-deps
  )

  // The host pushes nothing about the chat in front; opening it clears what was shown about it
  // (docs/specs/mobile/push.md).
  useFocusEffect(
    useCallback(() => {
      if (!hostId || !sessionId) return
      app.setScreen({ hostId, sessionId })
      clearChatNotifications(hostId, sessionId)
      return () => app.setScreen(null)
    }, [hostId, sessionId])
  )

  // The list follows what grows at its end only while the person is there; scrolled up, it stays
  // (docs/specs/fast-switching-and-chat-bottom.md).
  const follow = useRef(startFollowing())
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
    follow.current = afterScroll(follow.current, contentOffset.y, contentSize.height - (contentOffset.y + layoutMeasurement.height))
  }
  // Past the end rather than scrollToEnd: the list's own measure of its length lags what it shows, so
  // scrollToEnd can land short or even above where it was; the scroll view clamps an offset past the
  // end to the real end. Again once layout has settled.
  const toEnd = () => {
    if (!follow.current.following) return
    list.current?.scrollToOffset({ offset: PAST_THE_END, animated: false })
    requestAnimationFrame(() => {
      if (follow.current.following) list.current?.scrollToOffset({ offset: PAST_THE_END, animated: false })
    })
  }
  // A turn waiting on the person has not ended: its steps stay open and its Next steps hidden.
  const shown = useMemo(() => shownItems(transcript.items, busy), [transcript.items, busy])
  const canOperate = state?.scopes.includes('chats:operate') ?? false

  // The draft is kept a moment after the last keystroke, so a restart does not lose it.
  const setDraft = (text: string) => {
    setDraftState(text)
    if (draftTimer.current) clearTimeout(draftTimer.current)
    draftTimer.current = setTimeout(() => {
      if (hostId && sessionId) void app.queue.setDraft(hostId, sessionId, text)
    }, 400)
  }
  useEffect(() => () => {
    if (draftTimer.current) clearTimeout(draftTimer.current)
  }, [])
  // A stopped or failed turn gives its queued follow-ups back to the composer, ahead of what is written.
  const back = useObservable(app.givenBackTexts)
  useEffect(() => {
    if (back && back.hostId === hostId && back.sessionId === sessionId) setDraftState((current) => givenBack(back.texts, current))
  }, [back?.seq]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sends a prompt; false when it failed (the error shows above the composer).
  const sendText = async (text: string): Promise<boolean> => {
    if (!hostId || !sessionId) return false
    setSendError(null)
    // Sending is reading the end again.
    follow.current = { ...follow.current, following: true }
    try {
      await app.sendOrQueue(hostId, sessionId, text)
      return true
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
      return false
    }
  }

  const send = async () => {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    if (!(await sendText(text))) setDraftState((current) => current || text)
  }

  // A Next steps answer or "Ask to do this" (docs/specs/next-steps-card.md) sends as a prompt.
  const followUp = useMemo(() => (canOperate ? (text: string) => void sendText(text) : null), [canOperate, hostId, sessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Add to Inbox on Next steps actions, where the host shares its To do list (change 12).
  const todos = state?.todos ?? null
  const inbox = useMemo<AddToInbox | null>(
    () => (canOperate && todos && hostId && info ? { todos, add: (text) => app.addTodo(hostId, text, chatLink(info)) } : null),
    [canOperate, todos, hostId, info]
  )
  // The rows re-render when what their contexts give changes.
  const rowContext = useMemo(() => ({ followUp, inbox }), [followUp, inbox])

  // Links in replies open what they name: a thread of this host, a project's card, a run's sheet
  // (docs/specs/mobile/catch-up-2026-12.md, change 7). The chat's project's runs are loaded on each
  // connect; every change of a run arrives on its own after that.
  const [runSheet, setRunSheet] = useState<string | null>(null)

  // The agent and model it runs with, in the header; Claude's model names come from its folder's
  // catalog (docs/specs/mobile/catch-up-2026-12.md, change 9).
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [claudeModels, setClaudeModels] = useState<ChatModel[]>([])
  const folderId = reported?.folderId ?? null
  const isClaude = reported?.agent === 'claude'
  useEffect(() => {
    if (!hostId || !connected || !isClaude || !folderId) return
    let live = true
    void app
      .chatCatalog(hostId, folderId)
      .then((models) => live && setClaudeModels(models))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [hostId, connected, isClaude, folderId])
  const projectId = reported?.projectId ?? null
  useEffect(() => {
    if (connected && projectId) void connection?.loadRuns(projectId).catch(() => undefined)
  }, [connected, projectId, state?.generation]) // eslint-disable-line react-hooks/exhaustive-deps
  const runs = state?.runs
  const liveRuns = useMemo(() => (runs && sessionId ? liveRunsOf(Object.values(runs), sessionId) : []), [runs, sessionId])
  const sessions = state?.sessions
  const links = useMemo<MentionActions | null>(() => {
    if (!hostId) return null
    return {
      canOpen: (m) => m.kind === 'run' || m.kind === 'project' || (m.kind === 'thread' && Boolean(sessions?.some((s) => s.id === m.ref))),
      open: (m) => {
        if (m.kind === 'run') setRunSheet(m.ref)
        else if (m.kind === 'thread') router.push({ pathname: '/chat/[hostId]/[sessionId]', params: { hostId, sessionId: m.ref } })
        else if (m.kind === 'project') router.push({ pathname: '/projects', params: { focus: `${hostId}/${m.ref}` } })
      },
      runOf: (id) => runs?.[id]
    }
  }, [hostId, sessions, runs])

  // A new ask unfolds the dock; the composer is behind it until it is folded or answered.
  const [folded, setFolded] = useState(false)
  const firstAsk = mine[0]?.key
  useEffect(() => setFolded(false), [firstAsk])
  const composerShown = mine.length === 0 || folded

  const stop = () => {
    if (!hostId || !sessionId) return
    try {
      app.stop(hostId, sessionId)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
    }
  }
  const actions = composerActions({ busy, stopping, hasText: Boolean(draft.trim()), connected })

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: info?.title || t('Untitled chat'),
          // The chip carries the screen mark; without the chip, the mark stands alone.
          headerRight: () =>
            info ? canOperate ? <ModelChip info={info} models={claudeModels} onPress={() => setOptionsOpen(true)} /> : <ScreenMark info={info} /> : null
        }}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {!connected ? (
          <View style={{ padding: space.sm, backgroundColor: colors.surfaceRaised }}>
            <Text style={[styles.muted, { textAlign: 'center' }]}>{connectionLabel(state?.status)}</Text>
          </View>
        ) : null}
        <FlatList
          ref={list}
          data={shown}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <MentionContext.Provider value={links}>
              <FollowUpContext.Provider value={followUp}>
                <AddToInboxContext.Provider value={inbox}>
                  <TranscriptItemView item={item} />
                </AddToInboxContext.Provider>
              </FollowUpContext.Provider>
            </MentionContext.Provider>
          )}
          extraData={rowContext}
          contentContainerStyle={{ padding: space.md, gap: space.sm }}
          onScroll={onScroll}
          scrollEventThrottle={32}
          onContentSizeChange={toEnd}
          ListHeaderComponent={
            // A kept transcript (offline reading) shows while the host's load runs, without "Loading…".
            transcript.loading && transcript.items.length === 0 ? (
              <Text style={[styles.muted, { textAlign: 'center' }]}>{t('Loading…')}</Text>
            ) : transcript.error ? (
              <Text style={styles.error}>{t(transcript.error)}</Text>
            ) : undefined
          }
          ListFooterComponent={info ? <WorkingLine info={info} /> : undefined}
        />
        {/* The runs this chat started that are still going, above where the person acts. */}
        {liveRuns.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.sm, paddingVertical: space.xs }} testID="live-runs">
            {liveRuns.map((run) => (
              <RunChip key={run.id} run={run} onPress={() => setRunSheet(run.id)} />
            ))}
          </View>
        ) : null}
        {info && hostId ? <ComputerUseBar hostId={hostId} info={info} canOperate={connected && canOperate} /> : null}
        {info && hostId ? <UsageLimitBar hostId={hostId} info={info} items={transcript.items} canOperate={connected && canOperate} /> : null}
        <AskDock asks={mine} folded={folded} onFold={setFolded} />
        {sendError ? <Text style={[styles.error, { paddingHorizontal: space.md }]}>{t(sendError)}</Text> : null}
        {/* While an ask waits, the composer folds behind it; folding the ask brings it back. */}
        {composerShown && queued.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.xs }}>
            {queued.map((prompt) => (
              <Pressable
                key={prompt.id}
                accessibilityRole="button"
                accessibilityLabel={t('Remove queued message')}
                onPress={() => void app.queue.remove(prompt.id)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, maxWidth: '100%' }}
              >
                <Text style={styles.muted} numberOfLines={1}>
                  {t('Queued')}: {prompt.text}
                </Text>
                <Text style={styles.muted}>×</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {composerShown ? (
        <View style={{ flexDirection: 'row', gap: space.sm, padding: space.sm, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'flex-end' }}>
          {info ? (
            <View style={{ paddingBottom: 14 }} accessibilityLabel={phaseLabel(info) ?? undefined}>
              <PhaseDot info={info} />
            </View>
          ) : null}
          <TextInput
            style={[styles.input, { flex: 1, maxHeight: 140 }]}
            value={draft}
            onChangeText={setDraft}
            placeholder={t('Message')}
            placeholderTextColor={colors.muted}
            multiline
            editable={canOperate}
          />
          {/* While a turn is on, Stop takes Send's place; with something written, the send button queues it. */}
          {actions.stop === 'stop' ? <Button label={t('Stop')} kind="danger" disabled={!connected || !canOperate} onPress={stop} /> : null}
          {actions.stop === 'stopping' ? <Button label={t('Stopping…')} kind="danger" disabled onPress={() => undefined} /> : null}
          {actions.send ? (
            <Button
              label={actions.send === 'send' ? t('Send') : t('Queue')}
              kind={actions.stop ? 'secondary' : 'primary'}
              disabled={(connected && !canOperate) || !draft.trim()}
              onPress={() => void send()}
            />
          ) : null}
        </View>
        ) : null}
      </KeyboardAvoidingView>
      {info && hostId ? <ChatOptionsSheet hostId={hostId} info={info} models={claudeModels} visible={optionsOpen} onClose={() => setOptionsOpen(false)} /> : null}
      <RunSheet target={runSheet && hostId ? { hostId, runId: runSheet, projectId } : null} onClose={() => setRunSheet(null)} />
    </SafeAreaView>
  )
}

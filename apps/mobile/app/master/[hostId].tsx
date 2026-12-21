// The Master (docs/specs/master/overview.md): the host's one Master with its avatar, faded while
// paused, Talk to start a conversation from a first message, and its recent conversations.

import { useMemo, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import type { Master, SessionInfo } from '@zomfy/protocol'
import { canTalk, recentMasterChats, startMasterChat } from '../../src/lib/master'
import type { HostConnection } from '../../src/lib/host-connection'
import { Button, connectionLabel, Empty, MasterAvatar, StatusDot, statusLabel, styles } from '../../src/ui/components'
import { useConnection, useConnectionState, useHost } from '../../src/ui/hooks'
import { t } from '../../src/ui/i18n'
import { colors, space } from '../../src/ui/theme'

export default function MasterScreen() {
  const { hostId } = useLocalSearchParams<{ hostId: string }>()
  const host = useHost(hostId)
  const connection = useConnection(hostId)
  const state = useConnectionState(connection)
  const chats = useMemo(() => recentMasterChats(state?.sessions ?? []), [state?.sessions])
  const connected = state?.status === 'connected'
  const scopes = state?.scopes ?? []
  const master = state?.master ?? null
  const title = master?.name ?? t('Master')

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: host ? `${title} · ${host.hostName}` : title }} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {!connected ? <Text style={[styles.muted, { textAlign: 'center' }]}>{connectionLabel(state?.status)}</Text> : null}
          {!master ? (
            <Empty title={!connected ? t('Waiting for the host') : t('No Master on this host')} />
          ) : (
            <MasterCard
              master={master}
              hostId={hostId!}
              connection={connection}
              connected={connected}
              mayTalk={canTalk(master, scopes)}
              mayOperate={scopes.includes('chats:operate')}
              chats={chats}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function MasterCard(props: {
  master: Master
  hostId: string
  connection: HostConnection | undefined
  connected: boolean
  mayTalk: boolean
  mayOperate: boolean
  chats: SessionInfo[]
}) {
  const { master, hostId } = props
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const openChat = (sessionId: string) => router.push({ pathname: '/chat/[hostId]/[sessionId]', params: { hostId, sessionId } })

  const send = async () => {
    if (!props.connection) return
    setBusy(true)
    setError(null)
    try {
      const sessionId = await startMasterChat(props.connection, text)
      setText('')
      setOpen(false)
      openChat(sessionId)
    } catch (e) {
      // The text stays, so it can be sent again.
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.card} testID="master">
      <View style={styles.row}>
        <MasterAvatar master={master} size={40} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.text, { fontWeight: '600' }]} numberOfLines={1}>
            {master.name}
          </Text>
          {master.paused ? <Text style={styles.muted}>{t('Paused')}</Text> : null}
        </View>
        {props.mayTalk && !open ? <Button label={t('Talk')} kind="primary" onPress={() => setOpen(true)} /> : null}
      </View>
      {open ? (
        <View style={{ gap: space.sm }}>
          <TextInput
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
            value={text}
            onChangeText={setText}
            placeholder={t('Message to {name}', { name: master.name })}
            placeholderTextColor={colors.muted}
            multiline
            autoFocus
          />
          {!props.connected ? <Text style={styles.muted}>{t('Connect to the host to start a chat')}</Text> : null}
          {error ? <Text style={styles.error}>{t(error)}</Text> : null}
          <View style={[styles.row, { justifyContent: 'flex-end' }]}>
            <Button label={t('Cancel')} onPress={() => setOpen(false)} disabled={busy} />
            <Button label={t('Start chat')} kind="primary" busy={busy} disabled={!props.connected || !text.trim()} onPress={() => void send()} />
          </View>
        </View>
      ) : null}
      {!props.mayOperate && !master.paused ? <Text style={styles.muted}>{t('This phone may not start chats on this host')}</Text> : null}
      <Text style={[styles.sectionTitle, { marginTop: space.xs }]}>{t('Recent chats')}</Text>
      {props.chats.length === 0 ? <Text style={styles.muted}>{t('No chats with the Master yet')}</Text> : null}
      {props.chats.map((chat) => (
        <Pressable
          key={chat.id}
          style={({ pressed }) => [styles.row, { paddingVertical: space.xs }, pressed && { opacity: 0.6 }]}
          onPress={() => openChat(chat.id)}
        >
          <StatusDot status={chat.status} />
          <Text style={[styles.text, { flex: 1 }]} numberOfLines={1}>
            {chat.title || t('Untitled chat')}
          </Text>
          {chat.status !== 'idle' ? (
            <Text style={{ color: chat.status === 'error' ? colors.danger : colors.muted, fontSize: 12 }}>{statusLabel(chat.status)}</Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  )
}

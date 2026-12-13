// A paired host's name and connection: a coloured dot with the route in use, the retry countdown and
// the error while it is not connected, and Retry now / Pair again (Projects and Settings).

import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import type { PairedHost } from '../lib/host-connection'
import { Button, connectionColor, connectionLabel, routeLabel, styles } from './components'
import { useConnection, useConnectionState, useNow } from './hooks'
import { t } from './i18n'

export function HostStatus({ host, onPress }: { host: PairedHost; onPress?: () => void }) {
  const connection = useConnection(host.hostId)
  const state = useConnectionState(connection)
  const now = useNow()
  const retryIn = state?.status === 'offline' && state.nextRetryAt ? Math.max(0, Math.ceil((state.nextRetryAt - now) / 1000)) : null
  const head = (
    <>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={[styles.text, { fontSize: 17, fontWeight: '600', flex: 1 }]} numberOfLines={1}>
          {host.hostName}
        </Text>
        {onPress ? <Text style={styles.muted}>›</Text> : null}
      </View>
      <View style={styles.row}>
        <View accessibilityLabel={connectionLabel(state?.status)} style={[styles.dot, { backgroundColor: connectionColor(state?.status) }]} />
        <Text style={styles.muted}>
          {state?.status === 'connected' && state.route ? routeLabel(state.route) : connectionLabel(state?.status)}
          {retryIn !== null ? ` · ${t('Retrying in {seconds}s', { seconds: retryIn })}` : ''}
        </Text>
      </View>
    </>
  )
  // The card's buttons sit outside the pressable part: a button may not hold another.
  return (
    <View style={styles.card}>
      {onPress ? (
        <Pressable accessibilityRole="button" style={({ pressed }) => [{ gap: 8 }, pressed && { opacity: 0.6 }]} onPress={onPress}>
          {head}
        </Pressable>
      ) : (
        head
      )}
      {state?.error && state.status !== 'connected' ? <Text style={styles.error}>{t(state.error)}</Text> : null}
      {state?.status === 'offline' ? <Button label={t('Retry now')} onPress={() => connection?.retryNow()} /> : null}
      {state?.status === 'unpaired' ? <Button label={t('Pair again')} kind="primary" onPress={() => router.push('/pair')} /> : null}
    </View>
  )
}

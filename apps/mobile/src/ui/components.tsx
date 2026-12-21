import type { ReactNode } from 'react'
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { router, usePathname } from 'expo-router'
import type { Master, RemoteRoute, SessionStatus, TurnPhase } from '@zomfy/protocol'
import { masterAvatar, masterColour } from '../lib/master'
import type { ConnectionStatus } from '../lib/host-connection'
import { nowBadge } from '../lib/now-list'
import { useNowList } from './hooks'
import { t } from './i18n'
import { colors, phaseColors, space, statusColors } from './theme'
import { phaseOf, phaseText, phaseTextOf } from '../lib/turn-phase'

export function Button(props: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'danger'
  disabled?: boolean
  busy?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const kind = props.kind ?? 'secondary'
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' && styles.buttonPrimary,
        kind === 'danger' && styles.buttonDanger,
        (props.disabled || props.busy) && styles.buttonDisabled,
        pressed && styles.buttonPressed,
        props.style
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={kind === 'primary' ? colors.accentText : colors.text} />
      ) : (
        <Text style={[styles.buttonText, kind === 'primary' && styles.buttonTextPrimary]}>{props.label}</Text>
      )}
    </Pressable>
  )
}

export function StatusDot({ status }: { status: SessionStatus }) {
  return <View style={[styles.dot, { backgroundColor: statusColors[status] }]} />
}

/**
 * A thread's turn-taking state as a mark (docs/specs/ui-principles.md), told apart by shape as well
 * as colour: Your turn a filled dot with a halo, Needs your answer a larger filled dot, Working and
 * background work a ring, a failed turn a red square, Quiet a small grey dot. Its name is the
 * accessibility label.
 */
export function PhaseDot({ info, lifted }: { info: Parameters<typeof phaseText>[0]; /** The phase a helper under it lifts it to. */ lifted?: TurnPhase }) {
  const phase = lifted ?? phaseOf(info)
  const label = (lifted && lifted !== phaseOf(info) ? phaseTextOf(lifted, t) : phaseText(info, t)) ?? undefined
  // Sized for a glance at arm's length (docs/specs/mobile/catch-up-2026-12.md, change 2): 12-16 px.
  if (info.status === 'error') return <View accessibilityLabel={label} style={[mark.base, { borderRadius: 3, backgroundColor: statusColors.error }]} />
  const color = phaseColors[phase]
  switch (phase) {
    case 'needs-answer':
      return <View accessibilityLabel={label} style={[mark.base, { width: 16, height: 16, borderRadius: 8, backgroundColor: color }]} />
    case 'your-turn':
      return (
        <View accessibilityLabel={label} style={{ width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}40` }}>
          <View style={[mark.base, { width: 10, height: 10, borderRadius: 5, backgroundColor: color }]} />
        </View>
      )
    case 'working':
    case 'background':
      return <View accessibilityLabel={label} style={[mark.base, { borderWidth: 2, borderColor: color, borderStyle: phase === 'background' ? 'dashed' : 'solid' }]} />
    case 'quiet':
      return <View style={[mark.base, { width: 8, height: 8, borderRadius: 4, marginHorizontal: 2, backgroundColor: color }]} />
  }
}

/** The state's name, for a screen reader; null for a quiet thread. */
export const phaseLabel = (info: Parameters<typeof phaseText>[0]): string | null => phaseText(info, t)

export const statusLabel = (status: SessionStatus): string =>
  status === 'needs-you' ? t('Needs you') : status === 'working' ? t('Working') : status === 'error' ? t('Error') : t('Idle')

export const routeLabel = (route: RemoteRoute | null): string =>
  route?.kind === 'lan' ? t('Wi-Fi') : route?.kind === 'tailnet' ? t('Tailnet') : route?.kind === 'relay' ? t('Relay') : ''

export function connectionLabel(status: ConnectionStatus | undefined): string {
  switch (status) {
    case 'connected':
      return t('Connected')
    case 'connecting':
      return t('Connecting…')
    case 'unpaired':
      return t('Unpaired')
    case 'stopped':
      return t('Stopped')
    default:
      return t('Offline')
  }
}

export const connectionColor = (status: ConnectionStatus | undefined): string =>
  status === 'connected' ? colors.success : status === 'connecting' ? colors.warning : colors.danger

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  )
}

export function Empty({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {children}
    </View>
  )
}

/**
 * Now · Projects · Settings, along the bottom of the three main screens. Now carries a mark: the
 * number waiting for an answer or failed on the question colour, else a green dot for an unseen
 * Your turn.
 */
export function TabBar() {
  const pathname = usePathname()
  const badge = nowBadge(useNowList())
  const tabs = [
    { path: '/', label: t('Now'), badge: true },
    { path: '/projects', label: t('Projects'), badge: false },
    { path: '/settings', label: t('Settings'), badge: false }
  ]
  return (
    <View style={styles.tabBar}>
      {tabs.map((tab) => {
        const active = pathname === tab.path
        return (
          <Pressable
            key={tab.path}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.badge && badge.count > 0 ? `${tab.label} (${badge.count})` : tab.label}
            testID={`tab-${tab.path}`}
            style={styles.tab}
            onPress={() => !active && router.replace(tab.path as never)}
          >
            <View style={styles.row}>
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              {tab.badge && badge.count > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badge.count}</Text>
                </View>
              ) : tab.badge && badge.yourTurn ? (
                <View style={[styles.dot, { backgroundColor: phaseColors['your-turn'] }]} />
              ) : null}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: space.lg, gap: space.lg },
  text: { color: colors.text, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 13 },
  error: { color: colors.danger, fontSize: 14 },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: space.md, gap: space.sm, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: {
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    borderRadius: 10,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 15,
    borderWidth: 1,
    borderColor: colors.border
  },
  button: {
    minHeight: 40,
    paddingHorizontal: space.lg,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border
  },
  buttonPrimary: { backgroundColor: colors.accent, borderColor: colors.accent },
  buttonDanger: { borderColor: colors.danger },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.75 },
  buttonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  buttonTextPrimary: { color: colors.accentText },
  dot: { width: 10, height: 10, borderRadius: 5 },
  section: { gap: space.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.muted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  empty: { alignItems: 'center', padding: space.xl, gap: space.md },
  emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  emptyBody: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  tabBar: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  tab: { flex: 1, alignItems: 'center', paddingVertical: space.md },
  tabText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: colors.accent },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: phaseColors['needs-answer'] },
  badgeText: { color: colors.accentText, fontSize: 12, fontWeight: '700' }
})

const mark = StyleSheet.create({ base: { width: 12, height: 12, borderRadius: 6 } })

/** The Master's round avatar: its picture, or one or two characters on its colour; faded while paused. */
export function MasterAvatar({ master, size = 28 }: { master: Pick<Master, 'id' | 'name' | 'avatar' | 'paused'>; size?: number }) {
  const view = masterAvatar(master)
  const round = { width: size, height: size, borderRadius: size / 2, opacity: master.paused ? 0.4 : 1 }
  if (view.kind === 'image') return <Image source={{ uri: view.uri }} style={round} accessibilityIgnoresInvertColors />
  return (
    <View style={[round, { alignItems: 'center', justifyContent: 'center', backgroundColor: master.avatar ? colors.surfaceRaised : masterColour(master.id) }]}>
      <Text style={{ color: '#fff', fontSize: Math.round(size * 0.45), fontWeight: '700' }}>{view.text}</Text>
    </View>
  )
}

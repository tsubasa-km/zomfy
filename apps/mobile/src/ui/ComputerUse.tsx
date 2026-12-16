// A chat's computer use on the phone (docs/specs/mobile/catch-up-2026-12.md, change 10), as the
// desktop shows it (docs/specs/computer-use.md): a small screen mark on the chat's rows and in its
// header while it operates a window, an outline pulsing in the working blue while a call runs and a
// filled screen in the question colour while a card waits; and above the composer the target's
// name with a stop square. Picking the window stays on the desktop.

import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Pressable, Text, View } from 'react-native'
import type { SessionInfo } from '@zomfy/protocol'
import { operating, targetName } from '../lib/computer-use'
import { STOP_RETRY_MS } from '../lib/turn-control'
import { app } from './app-model'
import { t } from './i18n'
import { colors, phaseColors, space } from './theme'

const ACTING = phaseColors.working
const ASKING = phaseColors['needs-answer']

/** The screen mark; nothing while the chat's computer use is idle. */
export function ScreenMark({ info, size = 14 }: { info: Pick<SessionInfo, 'computerUse'> | null | undefined; size?: number }) {
  const activity = operating(info)
  const pulse = useRef(new Animated.Value(1)).current
  useEffect(() => {
    pulse.setValue(1)
    if (activity !== 'acting') return
    let loop: Animated.CompositeAnimation | null = null
    let cancelled = false
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled || reduced) return
      const to = (value: number) => Animated.timing(pulse, { toValue: value, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
      loop = Animated.loop(Animated.sequence([to(0.35), to(1)]))
      loop.start()
    })
    return () => {
      cancelled = true
      loop?.stop()
    }
  }, [activity, pulse])
  if (!activity) return null
  const color = activity === 'asking' ? ASKING : ACTING
  const height = Math.round(size * 0.7)
  return (
    <Animated.View
      accessibilityLabel={activity === 'asking' ? t('Computer use waits for you') : info?.computerUse?.wholeScreen ? t('Operating the whole screen') : t('Operating a window')}
      testID={`screen-mark-${activity}`}
      style={{ alignItems: 'center', opacity: pulse }}
    >
      <View style={{ width: size, height, borderRadius: 2, borderWidth: 2, borderColor: color, backgroundColor: activity === 'asking' ? color : 'transparent' }} />
      <View style={{ width: Math.round(size * 0.45), height: 2, marginTop: 1, borderRadius: 1, backgroundColor: color }} />
    </Animated.View>
  )
}

/** Above the composer while the chat operates: the mark, the target's name and Stop. */
export function ComputerUseBar({ hostId, info, canOperate }: { hostId: string; info: SessionInfo; canOperate: boolean }) {
  const activity = operating(info)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A new call after the stop, or the end of this one, gives Stop back; so does the wait running
  // out, as the turn's Stop does, should the host not report the end.
  useEffect(() => setStopping(false), [activity])
  useEffect(() => {
    if (!stopping) return
    const timer = setTimeout(() => setStopping(false), STOP_RETRY_MS)
    return () => clearTimeout(timer)
  }, [stopping])
  if (!activity) return null
  const stop = () => {
    setStopping(true)
    setError(null)
    app.stopComputerUse(hostId, info.id).catch((e: unknown) => {
      setStopping(false)
      setError(e instanceof Error ? t(e.message) : String(e))
    })
  }
  const color = activity === 'asking' ? ASKING : ACTING
  const name = targetName(info, t)
  return (
    <View testID="computer-use-bar" style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.sm, paddingTop: space.xs }}>
      <View
        style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: space.sm, borderRadius: 999, borderWidth: 1, borderColor: color, backgroundColor: `${color}22` }}
      >
        <ScreenMark info={info} />
        {name ? (
          <Text style={{ color: colors.text, fontSize: 13, flexShrink: 1 }} numberOfLines={1}>
            {name}
          </Text>
        ) : null}
      </View>
      {canOperate ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Stop computer use')}
          accessibilityState={{ disabled: stopping, busy: stopping }}
          testID="computer-use-stop"
          disabled={stopping}
          hitSlop={8}
          onPress={stop}
          style={({ pressed }) => ({
            width: 30,
            height: 30,
            borderRadius: 15,
            borderWidth: 1,
            borderColor: stopping ? colors.border : colors.danger,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: stopping ? 0.45 : pressed ? 0.6 : 1
          })}
        >
          <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: stopping ? colors.muted : colors.danger }} />
        </Pressable>
      ) : null}
      {error ? (
        <Text style={{ color: colors.danger, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
          {error}
        </Text>
      ) : null}
    </View>
  )
}

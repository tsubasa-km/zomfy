// The place the person acts next glows (docs/specs/composer-waiting-glow.md, on the phone as
// decision 8 of docs/specs/mobile/catch-up-2026-12.md): one accent pulse of about 2 s, then a static
// outline while it waits. Off, the border is the usual one.

import { useEffect, useRef, type ReactNode } from 'react'
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native'
import { colors } from './theme'

export function Glow({ active, style, children }: { active: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (!active) {
      pulse.setValue(0)
      return
    }
    pulse.setValue(0)
    const half = (to: number) => Animated.timing(pulse, { toValue: to, duration: 500, easing: Easing.inOut(Easing.quad), useNativeDriver: false })
    const run = Animated.sequence([half(2), half(1), half(2), half(1)])
    run.start()
    return () => run.stop()
  }, [active, pulse])
  // 0: the usual border; 1: the static outline; 2: the pulse's peak.
  const borderColor = pulse.interpolate({ inputRange: [0, 1, 2], outputRange: [colors.border, colors.accent, '#c7d4ff'] })
  const shadowOpacity = pulse.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 0.25, 0.8] })
  return (
    <Animated.View
      style={[
        { borderWidth: 1, borderRadius: 12, borderColor, shadowColor: colors.accent, shadowOpacity, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
        style
      ]}
    >
      {children}
    </Animated.View>
  )
}

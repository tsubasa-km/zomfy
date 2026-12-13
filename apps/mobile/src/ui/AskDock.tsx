// A chat's waiting asks, docked above the composer where the thumb is (docs/specs/mobile/
// catch-up-2026-12.md, change 3): at most half the screen, the first one glowing; folded, one line in
// the question colour that still says something waits, and the composer comes back.

import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import type { PendingAsk } from '../lib/asks'
import { AskCard } from './AskCard'
import { styles as shared } from './components'
import { t } from './i18n'
import { colors, phaseColors, space } from './theme'

const askLine = (ask: PendingAsk): string => ask.questions?.[0]?.question ?? ask.title

export function AskDock({ asks, folded, onFold }: { asks: readonly PendingAsk[]; folded: boolean; onFold: (folded: boolean) => void }) {
  const { height } = useWindowDimensions()
  const first = asks[0]
  if (!first) return null
  if (folded) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Show')}
        testID="ask-dock-folded"
        onPress={() => onFold(false)}
        style={({ pressed }) => [local.folded, pressed && { opacity: 0.7 }]}
      >
        <View style={local.mark}>
          <Text style={local.markText}>?</Text>
        </View>
        <Text style={[shared.text, { flex: 1 }]} numberOfLines={1}>
          {askLine(first)}
        </Text>
        {asks.length > 1 ? <Text style={shared.muted}>1/{asks.length}</Text> : null}
        <Text style={shared.muted}>▴</Text>
      </Pressable>
    )
  }
  return (
    <View style={[local.dock, { maxHeight: Math.round(height * 0.5) }]} testID="ask-dock">
      <Pressable accessibilityRole="button" accessibilityLabel={t('Fold')} hitSlop={8} onPress={() => onFold(true)} style={local.handle}>
        <View style={local.grip} />
      </Pressable>
      <ScrollView contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.sm, paddingBottom: space.sm }} keyboardShouldPersistTaps="handled">
        {asks.map((ask, i) => (
          <AskCard key={ask.key} ask={ask} glow={i === 0} />
        ))}
      </ScrollView>
    </View>
  )
}

const local = StyleSheet.create({
  dock: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
  handle: { alignItems: 'center', paddingVertical: space.sm },
  grip: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  folded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.md,
    borderTopWidth: 2,
    borderTopColor: phaseColors['needs-answer'],
    backgroundColor: colors.surface
  },
  mark: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: phaseColors['needs-answer'] },
  markText: { color: colors.accentText, fontWeight: '800', fontSize: 13 }
})

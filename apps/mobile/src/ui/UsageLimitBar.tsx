// Above the composer while a chat is stopped by its agent's usage limit (docs/specs/mobile/catch-up-2026-12.md,
// change 11; the desktop's NativeChatUsageLimitBanner): an hourglass while the daemon will resume it
// and a pause mark while it will not, the line saying when, and the switch that turns the daemon's
// resume on or off for this chat. The resume itself runs on the host, with the phone away.

import { useState } from 'react'
import { Switch, Text, View } from 'react-native'
import { chatAgentLabel, type SessionInfo } from '@zomfy/protocol'
import type { TranscriptItem } from '../lib/transcript'
import { limitText, limitView } from '../lib/usage-limit'
import { app } from './app-model'
import { useNow } from './hooks'
import { t } from './i18n'
import { colors, phaseColors, space } from './theme'

export function UsageLimitBar({ hostId, info, items, canOperate }: { hostId: string; info: SessionInfo; items: readonly TranscriptItem[]; canOperate: boolean }) {
  const now = useNow()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const view = limitView(info, items, now)
  if (!view) return null
  const on = view.autoResume !== null
  const set = (enabled: boolean) => {
    setPending(true)
    setError(null)
    app
      .setAutoResume(hostId, info.id, enabled, view.resetsAt)
      .catch((e: unknown) => setError(e instanceof Error ? t(e.message) : String(e)))
      .finally(() => setPending(false))
  }
  return (
    <View
      testID="usage-limit-bar"
      style={{ marginHorizontal: space.sm, marginTop: space.xs, padding: space.sm, gap: space.xs, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={{ fontSize: 16, color: on ? phaseColors.background : colors.muted }} accessibilityElementsHidden importantForAccessibility="no">
          {on ? '⏳' : '⏸'}
        </Text>
        <Text testID="usage-limit-status" style={{ flex: 1, color: colors.text, fontSize: 13, fontVariant: ['tabular-nums'] }}>
          {limitText(view.status, chatAgentLabel(info.agent), t, now)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Switch
          testID="usage-limit-auto-resume"
          accessibilityLabel={t('Resume automatically when the limit resets')}
          value={on}
          disabled={!canOperate || pending}
          onValueChange={set}
          trackColor={{ true: colors.accent, false: colors.border }}
          thumbColor={colors.text}
        />
        <Text style={{ flex: 1, color: colors.muted, fontSize: 12 }}>{t('Resume automatically when the limit resets')}</Text>
      </View>
      {error ? <Text style={{ color: colors.danger, fontSize: 12 }}>{error}</Text> : null}
    </View>
  )
}

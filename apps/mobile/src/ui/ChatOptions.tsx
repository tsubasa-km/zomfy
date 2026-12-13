// The open chat's agent and model (docs/specs/mobile/catch-up-2026-12.md, change 9): a chip in the
// header with the agent's mark and "Opus · High" (Fast while on), and a sheet behind it that changes
// the model, effort, Fast mode or permission mode for the next turn. Claude's through setOptions with
// its folder's catalog; a Codex or ACP agent's through its own options (setAgentOption); every
// agent's permission mode through setOptions.

import { useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native'
import { chatAgentLabel, type ChatModel, type SessionInfo } from '@zomfy/protocol'
import { agentLetter, agentSlots, chipText, currentPermission, effortName, PERMISSION_NAMES, permissionModes } from '../lib/chat-options'
import { app } from './app-model'
import { Section, styles as shared } from './components'
import { ScreenMark } from './ComputerUse'
import { t } from './i18n'
import { colors, space } from './theme'

type Choice = { value: string; name: string }

function Chips({ choices, value, onPick, testID }: { choices: Choice[]; value: string | null; onPick: (value: string) => void; testID: string }) {
  return (
    <View style={local.chips}>
      {choices.map((choice) => {
        const on = choice.value === value
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            testID={`${testID}-${choice.value}`}
            onPress={() => !on && onPick(choice.value)}
            style={({ pressed }) => [local.choice, on && local.choiceOn, pressed && { opacity: 0.7 }]}
          >
            <Text style={[local.choiceText, on && local.choiceTextOn]} numberOfLines={1}>
              {choice.name}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** The header's chip: the agent's mark and what it runs with, led by the screen mark while the chat operates a window. */
export function ModelChip({ info, models, onPress }: { info: SessionInfo; models: readonly ChatModel[]; onPress: () => void }) {
  const label = chatAgentLabel(info.agent)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${chipText(info, models, t)}`}
      testID="chat-model-chip"
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [local.chip, pressed && { opacity: 0.7 }]}
    >
      <ScreenMark info={info} />
      <View style={[local.mark, info.agent === 'claude' && local.markClaude]}>
        <Text style={local.markText}>{agentLetter(label)}</Text>
      </View>
      <Text style={local.chipText} numberOfLines={1}>
        {chipText(info, models, t)}
      </Text>
    </Pressable>
  )
}

export function ChatOptionsSheet({ hostId, info, models, visible, onClose }: { hostId: string; info: SessionInfo; models: readonly ChatModel[]; visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions()
  const [error, setError] = useState<string | null>(null)
  if (!visible) return null
  const run = (change: Promise<void>) => {
    setError(null)
    change.catch((e: unknown) => setError(e instanceof Error ? t(e.message) : String(e)))
  }
  const claude = info.agent === 'claude'
  const slots = agentSlots(info.agentState?.options ?? [])
  const model = models.find((m) => m.value === (info.options.model ?? 'default'))
  const modes = permissionModes(info, models)
  const mode = currentPermission(info)
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={local.backdrop} onPress={onClose} accessibilityLabel={t('Close')} />
      <View style={[local.sheet, { maxHeight: Math.round(height * 0.8) }]} testID="chat-options-sheet">
        <ScrollView contentContainerStyle={{ gap: space.md }}>
          <Text style={[shared.text, { fontWeight: '700', fontSize: 17 }]}>{chatAgentLabel(info.agent)}</Text>
          {claude ? (
            <>
              {models.length > 0 ? (
                <Section title={t('Model')}>
                  <Chips
                    choices={models.map((m) => ({ value: m.value, name: m.displayName }))}
                    value={info.options.model ?? 'default'}
                    onPick={(value) => run(app.setChatOptions(hostId, info.id, { model: value === 'default' ? null : value, effort: null }))}
                    testID="chat-model"
                  />
                </Section>
              ) : null}
              {model && model.efforts.length > 0 ? (
                <Section title={t('Effort')}>
                  <Chips
                    choices={[{ value: 'default', name: t('Default') }, ...model.efforts.map((e) => ({ value: e, name: effortName(e, t) }))]}
                    value={info.options.effort ?? 'default'}
                    onPick={(value) => run(app.setChatOptions(hostId, info.id, { effort: model.efforts.find((e) => e === value) ?? null }))}
                    testID="chat-effort"
                  />
                </Section>
              ) : null}
            </>
          ) : (
            <>
              {slots.model ? (
                <Section title={t('Model')}>
                  <Chips choices={slots.model.choices} value={slots.model.currentValue} onPick={(value) => run(app.setAgentOption(hostId, info.id, slots.model!.id, value))} testID="chat-model" />
                </Section>
              ) : null}
              {slots.effort ? (
                <Section title={t('Effort')}>
                  <Chips
                    choices={slots.effort.choices.map((c) => ({ value: c.value, name: effortName(c.value, t, c.name) }))}
                    value={slots.effort.currentValue}
                    onPick={(value) => run(app.setAgentOption(hostId, info.id, slots.effort!.id, value))}
                    testID="chat-effort"
                  />
                </Section>
              ) : null}
              {slots.speed ? (
                <View style={[shared.row, { justifyContent: 'space-between' }]}>
                  <Text style={shared.text}>{t('Fast mode')}</Text>
                  <Switch testID="chat-fast" value={slots.speed.currentValue === 'on'} onValueChange={(on) => run(app.setAgentOption(hostId, info.id, slots.speed!.id, on ? 'on' : 'off'))} />
                </View>
              ) : null}
            </>
          )}
          {modes.length > 0 ? (
            <Section title={t('Permissions')}>
              <Chips
                choices={modes.map((m) => ({ value: m, name: t(PERMISSION_NAMES[m]) }))}
                value={mode}
                onPick={(value) => {
                  const picked = modes.find((m) => m === value)
                  if (picked) run(app.setChatOptions(hostId, info.id, { permissionMode: picked }))
                }}
                testID="chat-permission"
              />
            </Section>
          ) : null}
          {error ? <Text style={shared.error}>{error}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  )
}

const local = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 190, minHeight: 32, paddingHorizontal: space.sm, marginRight: space.sm, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised },
  chipText: { color: colors.text, fontSize: 13, flexShrink: 1 },
  mark: { width: 18, height: 18, borderRadius: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border },
  markClaude: { backgroundColor: '#d97757' },
  markText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  backdrop: { flex: 1, backgroundColor: '#00000080' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: space.lg,
    paddingBottom: space.xl,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  choice: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, maxWidth: '100%' },
  choiceOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  choiceText: { color: colors.text, fontSize: 14 },
  choiceTextOn: { color: colors.accentText, fontWeight: '600' }
})

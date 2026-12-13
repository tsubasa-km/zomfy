// A workflow run on the phone (docs/specs/mobile/catch-up-2026-12.md, change 7; the desktop's
// docs/specs/workflows-in-chat.md): its mark, as on the desktop's run chip (a turning ring while it
// runs, the question colour with a halo while it waits, green when done, a red square when it
// failed, a grey ring when stopped, an hourglass while it waits to try a step again); a chip naming
// it; and a sheet with its steps, its question with an answer box, Stop and Resume.

import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import type { WorkflowRun } from '@zomfy/protocol'
import { runActions, runMark, runSteps, type RunMark } from '../lib/workflow-runs'
import { app } from './app-model'
import { Button, styles as shared } from './components'
import { useConnection, useConnectionState } from './hooks'
import { t } from './i18n'
import { colors, phaseColors, space } from './theme'

const MARK_NAMES: Record<RunMark, string> = {
  running: 'Running',
  retrying: 'Trying again',
  waiting: 'Waiting for you',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped'
}

export function RunMarkView({ mark, size = 12 }: { mark: RunMark; size?: number }) {
  const label = t(MARK_NAMES[mark])
  const round = { width: size, height: size, borderRadius: size / 2 }
  switch (mark) {
    case 'running':
      return <ActivityIndicator accessibilityLabel={label} size={size + 4} color={phaseColors.working} />
    case 'retrying':
      return <Text accessibilityLabel={label} style={{ color: phaseColors.background, fontSize: size + 2 }}>⧗</Text>
    case 'waiting':
      return (
        <View accessibilityLabel={label} style={[round, { width: size + 4, height: size + 4, borderRadius: (size + 4) / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: `${phaseColors['needs-answer']}40` }]}>
          <View style={[round, { backgroundColor: phaseColors['needs-answer'] }]} />
        </View>
      )
    case 'done':
      return <View accessibilityLabel={label} style={[round, { backgroundColor: colors.success }]} />
    case 'failed':
      return <View accessibilityLabel={label} style={[round, { borderRadius: 3, backgroundColor: colors.danger }]} />
    case 'stopped':
      return <View accessibilityLabel={label} style={[round, { borderWidth: 2, borderColor: colors.muted }]} />
  }
}

/** A run named by its workflow, with its mark; a waiting one is filled in the question colour. */
export function RunChip({ run, onPress }: { run: WorkflowRun; onPress: () => void }) {
  const mark = runMark(run)
  return (
    <Pressable
      accessibilityRole="button"
      testID={`run-chip-${run.id}`}
      onPress={onPress}
      style={({ pressed }) => [local.chip, mark === 'waiting' && local.chipWaiting, pressed && { opacity: 0.7 }]}
    >
      <RunMarkView mark={mark} size={10} />
      <Text style={[shared.text, { fontSize: 13 }, mark === 'waiting' && { color: colors.accentText, fontWeight: '600' }]} numberOfLines={1}>
        {run.workflow.name}
      </Text>
    </Pressable>
  )
}

export function RunSheet({ target, onClose }: { target: { hostId: string; runId: string; projectId?: string | null } | null; onClose: () => void }) {
  const state = useConnectionState(useConnection(target?.hostId))
  const { height } = useWindowDimensions()
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [looked, setLooked] = useState(false)
  useEffect(() => {
    setAnswer('')
    setError(null)
    setLooked(false)
    if (target) void app.findRun(target.hostId, target.runId, target.projectId).finally(() => setLooked(true))
  }, [target?.hostId, target?.runId]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!target) return null
  const run = state?.runs[target.runId]

  const act = async (action: Parameters<typeof app.runAction>[2]) => {
    setBusy(true)
    setError(null)
    try {
      await app.runAction(target.hostId, target.runId, action)
      if (typeof action === 'object') setAnswer('')
    } catch (e) {
      setError(e instanceof Error ? t(e.message) : String(e))
    } finally {
      setBusy(false)
    }
  }

  const actions = run ? runActions(run) : null
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={local.backdrop} onPress={onClose} accessibilityLabel={t('Close')} />
      <View style={[local.sheet, { maxHeight: Math.round(height * 0.75) }]} testID="run-sheet">
        {!run ? (
          looked ? <Text style={shared.muted}>{t('This run is not on this host')}</Text> : <ActivityIndicator color={colors.accent} />
        ) : (
          <>
            <View style={shared.row}>
              <RunMarkView mark={runMark(run)} size={14} />
              <Text style={[shared.text, { flex: 1, fontSize: 17, fontWeight: '700' }]} numberOfLines={1}>
                {run.workflow.name}
              </Text>
            </View>
            {run.task ? (
              <Text style={shared.muted} numberOfLines={3}>
                {run.task}
              </Text>
            ) : null}
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
              {runSteps(run).map((step) => (
                <View key={step.id} style={shared.row}>
                  <Text style={[local.stepMark, { color: step.running ? phaseColors.working : colors.success }]}>{step.running ? '…' : '✓'}</Text>
                  <Text style={[shared.text, { flex: 1 }]} numberOfLines={1}>
                    {step.label}
                  </Text>
                  {step.outcome ? <Text style={local.outcome}>{step.outcome}</Text> : null}
                </View>
              ))}
            </ScrollView>
            {run.status === 'failed' || run.status === 'stopped' ? (run.endReason ? <Text style={shared.error}>{run.endReason}</Text> : null) : null}
            {actions?.answer ? (
              <View style={local.question}>
                <Text style={[shared.text, { fontWeight: '600' }]}>{run.waiting!.question}</Text>
                <TextInput style={shared.input} value={answer} onChangeText={setAnswer} multiline placeholder={t('Your answer')} placeholderTextColor={colors.muted} testID="run-answer" />
                <Button label={t('Answer')} kind="primary" busy={busy} disabled={!answer.trim()} onPress={() => void act({ answer: answer.trim() })} />
              </View>
            ) : null}
            <View style={local.buttons}>
              {actions?.stop ? <Button label={t('Stop')} kind="danger" busy={busy} onPress={() => void act('stop')} /> : null}
              {actions?.resume ? <Button label={t('Resume')} kind="primary" busy={busy} onPress={() => void act('resume')} /> : null}
            </View>
          </>
        )}
        {error ? <Text style={shared.error}>{error}</Text> : null}
      </View>
    </Modal>
  )
}

const local = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#00000080' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.md,
    padding: space.lg,
    paddingBottom: space.xl,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.border
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 220,
    minHeight: 32,
    paddingHorizontal: space.sm,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised
  },
  chipWaiting: { backgroundColor: phaseColors['needs-answer'], borderColor: phaseColors['needs-answer'] },
  stepMark: { width: 16, textAlign: 'center', fontWeight: '700' },
  outcome: { color: colors.muted, fontSize: 12 },
  question: { gap: space.sm, padding: space.sm, borderRadius: 8, borderWidth: 1, borderColor: phaseColors['needs-answer'] },
  buttons: { flexDirection: 'row', gap: space.sm }
})

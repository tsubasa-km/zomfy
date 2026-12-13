// An approval or an agent's questions, answerable in place (the Chat screen's dock and Now). No
// heading words: the question colour and mark say what it is (docs/specs/ui-principles.md). Options
// come in the asker's order; a split shows its parts and where they merge, a plan its Markdown; a
// single-choice question answers on a tap (docs/specs/mobile/catch-up-2026-12.md, change 3).

import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { answersOnTap, orderedOptions, planOf, splitViewOf, type SplitView } from '../lib/ask-view'
import { optionResponse, questionResponse, skipQuestionsResponse, type AgentQuestion, type PendingAsk } from '../lib/asks'
import { app } from './app-model'
import { Button, styles as shared } from './components'
import { Glow } from './Glow'
import { t } from './i18n'
import { Markdown } from './Markdown'
import { colors, space } from './theme'

function inputSummary(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null
  const record = input as Record<string, unknown>
  for (const key of ['command', 'file_path', 'path', 'url', 'description']) {
    if (typeof record[key] === 'string' && record[key]) return record[key] as string
  }
  return null
}

export function AskCard({ ask, context, glow = false }: { ask: PendingAsk; context?: string; glow?: boolean }) {
  return (
    <Glow active={glow} style={[local.card, !glow && local.cardIdle]}>
      {context ? <Text style={shared.muted}>{context}</Text> : null}
      {ask.questions ? <QuestionBody ask={ask} questions={ask.questions} /> : <ApprovalBody ask={ask} />}
    </Glow>
  )
}

function SplitDetails({ split }: { split: SplitView }) {
  return (
    <View style={local.details}>
      {split.facts ? (
        <Text style={local.branch} accessibilityLabel={t('Merged into {branch}', { branch: split.facts.mergeInto })}>
          ⎇ {split.facts.mergeInto}
        </Text>
      ) : null}
      {split.facts?.newRepository ? (
        <Text style={[shared.muted, { color: colors.warning }]}>⚑ {t('This folder becomes a git repository')}</Text>
      ) : null}
      {split.facts?.newRepository && split.facts.newRepository.leftOut.length > 0 ? (
        <Text style={local.files} accessibilityLabel={t('Left out of git: over 50 MB')}>
          ⊘ {split.facts.newRepository.leftOut.join(', ')}
        </Text>
      ) : null}
      {split.goal ? <Text style={shared.text}>{split.goal}</Text> : null}
      {split.parts.map((part, i) => (
        <View key={i} style={local.part}>
          <Text style={[shared.text, { fontWeight: '600' }]}>{part.title ?? t('Untitled part')}</Text>
          {part.task ? <Text style={shared.muted}>{part.task}</Text> : null}
          {part.owns.length > 0 ? <Text style={local.files}>{part.owns.join(', ')}</Text> : null}
        </View>
      ))}
    </View>
  )
}

function ApprovalBody({ ask }: { ask: PendingAsk }) {
  const split = splitViewOf(ask)
  const plan = split ? null : planOf(ask.input)
  const detail = split || plan ? null : inputSummary(ask.input)
  const options = orderedOptions(ask)
  return (
    <>
      <Text style={local.title}>{split ? t('Split this work into {count} parts?', { count: split.parts.length }) : ask.title}</Text>
      {split ? <SplitDetails split={split} /> : null}
      {plan ? (
        <View style={local.details}>
          <Markdown text={plan} />
        </View>
      ) : null}
      {detail && detail !== ask.title ? (
        <Text style={local.code} numberOfLines={8}>
          {detail}
        </Text>
      ) : null}
      <View style={local.options}>
        {options.map((option, i) => (
          <Button
            key={option.optionId}
            label={option.name}
            kind={i === 0 ? (option.kind.startsWith('reject') ? 'danger' : 'primary') : 'secondary'}
            onPress={() => app.asks.answer(ask.key, optionResponse(option.optionId))}
          />
        ))}
      </View>
    </>
  )
}

function QuestionBody({ ask, questions }: { ask: PendingAsk; questions: AgentQuestion[] }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  const oneTap = answersOnTap(questions)

  const toggle = (q: AgentQuestion, label: string) => {
    // One question, one choice, nothing typed: the tap is the answer.
    if (oneTap && !typed[q.question]?.trim()) {
      app.asks.answer(ask.key, questionResponse({ [q.question]: label }))
      return
    }
    setPicked((current) => {
      const now = current[q.question] ?? []
      const next = q.multiSelect ? (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]) : now.includes(label) ? [] : [label]
      return { ...current, [q.question]: next }
    })
  }

  const answers: Record<string, string> = {}
  for (const q of questions) {
    const own = typed[q.question]?.trim()
    const value = own || (picked[q.question] ?? []).join(', ')
    if (value) answers[q.question] = value
  }
  const complete = questions.every((q) => answers[q.question])
  const typedAny = questions.some((q) => typed[q.question]?.trim())

  return (
    <>
      {questions.map((q) => (
        <View key={q.question} style={local.question}>
          {q.header ? <Text style={local.header}>{q.header}</Text> : null}
          <Text style={local.title}>{q.question}</Text>
          {q.options.map((option) => {
            const selected = (picked[q.question] ?? []).includes(option.label)
            return (
              <Pressable
                key={option.label}
                accessibilityRole={q.multiSelect ? 'checkbox' : oneTap ? 'button' : 'radio'}
                accessibilityState={{ checked: selected }}
                testID={`ask-option-${option.label}`}
                onPress={() => toggle(q, option.label)}
                style={({ pressed }) => [local.choice, selected && local.choiceSelected, pressed && local.choicePressed]}
              >
                {oneTap ? null : <Text style={local.choiceMark}>{q.multiSelect ? (selected ? '☑' : '☐') : selected ? '◉' : '○'}</Text>}
                <View style={{ flex: 1 }}>
                  <Text style={[shared.text, oneTap && { fontWeight: '600' }]}>{option.label}</Text>
                  {option.description ? <Text style={shared.muted}>{option.description}</Text> : null}
                </View>
              </Pressable>
            )
          })}
          <TextInput
            style={shared.input}
            placeholder={t('Or type your own answer')}
            placeholderTextColor={colors.muted}
            value={typed[q.question] ?? ''}
            onChangeText={(text) => setTyped((current) => ({ ...current, [q.question]: text }))}
            multiline
          />
        </View>
      ))}
      <View style={local.options}>
        {!oneTap || typedAny ? (
          <Button label={t('Answer')} kind="primary" disabled={!complete} onPress={() => app.asks.answer(ask.key, questionResponse(answers))} />
        ) : null}
        <Button label={t('Skip')} onPress={() => app.asks.answer(ask.key, skipQuestionsResponse())} />
      </View>
    </>
  )
}

const local = StyleSheet.create({
  card: { backgroundColor: colors.surface, padding: space.md, gap: space.sm },
  cardIdle: { borderColor: colors.warning },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  header: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  details: { gap: space.sm, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: space.sm },
  branch: { color: colors.text, fontFamily: 'monospace', fontSize: 13 },
  files: { color: colors.muted, fontFamily: 'monospace', fontSize: 12 },
  part: { gap: 2 },
  code: {
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 12,
    backgroundColor: colors.background,
    padding: space.sm,
    borderRadius: 6
  },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  question: { gap: space.sm },
  choice: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
    minHeight: 44,
    padding: space.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border
  },
  choiceSelected: { borderColor: colors.accent, backgroundColor: colors.userBubble },
  choicePressed: { backgroundColor: colors.userBubble },
  choiceMark: { color: colors.accent, fontSize: 16, width: 20 }
})

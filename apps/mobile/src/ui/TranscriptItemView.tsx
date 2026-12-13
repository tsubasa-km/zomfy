// The phone shows no chips: a mention reads as its sigil and label (docs/specs/mention-sigils.md).
import { mentionsToPlainText } from '@zomfy/protocol'
import { createContext, memo, useContext, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import type { NextStepCommand, NextSteps } from '@zomfy/protocol'
import { stepCounts, stepFollowUp, toolSummary, type ShownItem } from '../lib/transcript'
import { styles as shared } from './components'
import { t } from './i18n'
import { AddToInboxButton } from './Inbox'
import { Inline, Markdown, MentionContext } from './Markdown'
import { RunChip } from './RunSheet'
import { colors, space } from './theme'

/** The run a chat started, under the notice that says so: a live chip opening its sheet. */
function NoticeRun({ runId }: { runId: string }) {
  const links = useContext(MentionContext)
  const run = links?.runOf(runId)
  if (!run || !links) return null
  return <RunChip run={run} onPress={() => links.open({ kind: 'run', ref: runId })} />
}

/** Sends a prompt in the open chat (a Next steps answer, "Ask to do this"); null where it cannot take one. */
export const FollowUpContext = createContext<((text: string) => void) | null>(null)

const MAX_SHOWN = 4000

const clip = (text: string): string => (text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN)}…` : text)

function inputText(input: unknown): string {
  if (input === null || input === undefined) return ''
  if (typeof input === 'string') return input
  try {
    return JSON.stringify(input, null, 2)
  } catch {
    return String(input)
  }
}

const toolMark = (status: string): string =>
  status === 'completed' ? '✓' : status === 'failed' ? '✗' : status === 'stopped' ? '■' : status === 'in_progress' ? '…' : '•'

const toolColor = (status: string): string =>
  status === 'failed' ? colors.danger : status === 'completed' ? colors.success : status === 'stopped' ? colors.muted : colors.accent

/**
 * A finished turn's thinking and tool calls as one row (docs/specs/mobile/catch-up-2026-12.md,
 * change 2): its marks and counts, opening to the steps themselves.
 */
function StepsRow({ items }: { items: Extract<ShownItem, { kind: 'steps' }>['items'] }) {
  const [open, setOpen] = useState(false)
  const counts = stepCounts(items)
  const marks = [
    { mark: '✓', count: counts.done, color: colors.success },
    { mark: '✗', count: counts.failed, color: colors.danger },
    { mark: '■', count: counts.stopped, color: colors.muted },
    { mark: '…', count: counts.open, color: colors.accent },
    { mark: '∴', count: counts.thoughts, color: colors.muted }
  ].filter((m) => m.count > 0)
  return (
    <View style={local.steps}>
      <Pressable
        onPress={() => setOpen(!open)}
        style={local.stepsLine}
        accessibilityRole="button"
        accessibilityLabel={t('{count} steps', { count: items.length })}
        accessibilityState={{ expanded: open }}
      >
        <Text style={shared.muted}>{open ? '▾' : '▸'}</Text>
        {marks.map((m) => (
          <Text key={m.mark} style={[local.stepCount, { color: m.color }]}>
            {m.mark} {m.count}
          </Text>
        ))}
      </Pressable>
      {open ? (
        <View style={local.stepsBody}>
          {items.map((item) => (
            <TranscriptItemView key={item.id} item={item} />
          ))}
        </View>
      ) : null}
    </View>
  )
}

const planMark = (status: string): string => (status === 'completed' ? '☑' : status === 'in_progress' ? '◐' : '☐')

function Collapsible({ line, mark, markColor, children }: { line: string; mark: string; markColor: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <View style={local.tool}>
      <Pressable onPress={() => setOpen(!open)} style={local.toolLine} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={[local.toolMark, { color: markColor }]}>{mark}</Text>
        <Text style={local.toolText} numberOfLines={open ? undefined : 1}>
          {line}
        </Text>
        <Text style={shared.muted}>{open ? '▾' : '▸'}</Text>
      </Pressable>
      {open ? <View style={local.toolBody}>{children()}</View> : null}
    </View>
  )
}

export const TranscriptItemView = memo(function TranscriptItemView({ item }: { item: ShownItem }) {
  switch (item.kind) {
    case 'user':
      return (
        <View style={local.userBubble}>
          <Text style={shared.text} selectable>
            {mentionsToPlainText(item.text)}
          </Text>
        </View>
      )
    case 'agent':
      return <Markdown text={item.text} />
    case 'steps':
      return <StepsRow items={item.items} />
    case 'thought':
      return (
        <Collapsible line={t('Thinking')} mark="∴" markColor={colors.muted}>
          {() => <Text style={[shared.muted, local.italic]}>{clip(mentionsToPlainText(item.text))}</Text>}
        </Collapsible>
      )
    case 'tool': {
      return (
        <Collapsible line={toolSummary(item)} mark={toolMark(item.status)} markColor={toolColor(item.status)}>
          {() => (
            <>
              {item.input !== null ? (
                <Text style={local.code} selectable>
                  {clip(inputText(item.input))}
                </Text>
              ) : null}
              {item.output ? (
                <Text style={local.code} selectable>
                  {clip(item.output)}
                </Text>
              ) : null}
            </>
          )}
        </Collapsible>
      )
    }
    case 'next-steps':
      return <NextStepsCard steps={item.steps} followUp={item.followUp} />
    case 'plan':
      return (
        <View style={[shared.card, local.plan]}>
          <Text style={shared.sectionTitle}>{t('Plan')}</Text>
          {item.entries.map((entry, i) => (
            <View key={i} style={shared.row}>
              <Text style={{ color: entry.status === 'completed' ? colors.success : colors.muted }}>{planMark(entry.status)}</Text>
              <Text style={[shared.text, entry.status === 'completed' && local.done]}>{entry.content}</Text>
            </View>
          ))}
        </View>
      )
    case 'notice': {
      const color = item.severity === 'error' ? colors.danger : item.severity === 'warning' ? colors.warning : colors.muted
      return (
        <View style={local.notice}>
          <Text style={[local.noticeText, { color }]}>{item.title}</Text>
          {item.description ? <Text style={[shared.muted, local.center]}>{item.description}</Text> : null}
          {item.runId ? <NoticeRun runId={item.runId} /> : null}
        </View>
      )
    }
  }
})

/**
 * A turn's next steps (docs/specs/next-steps-card.md): the person's next actions, numbered and strong, then
 * the question, then the agent's own steps small and muted behind an arrow. No headings.
 */
function NextStepsCard({ steps: { you, agent, ask }, followUp }: { steps: NextSteps; followUp: string | undefined }) {
  const send = useContext(FollowUpContext)
  const [picked, setPicked] = useState<string | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const forPerson = you.length > 0 || Boolean(ask)
  // The question's answer: pressed here, or the prompt the person sent next when it is one of the options.
  const answer = picked ?? (ask && followUp !== undefined && ask.options.includes(followUp) ? followUp : null)
  return (
    <View style={[shared.card, local.nextSteps, !forPerson && local.quietCard]} accessibilityLabel={t('Next steps')}>
      {you.map((step, i) => (
        <View key={i} style={[shared.row, local.top]}>
          <Text style={local.stepNumber}>{i + 1}</Text>
          <View style={local.actionBody}>
            <Inline text={step.text} style={local.action} />
            {step.command ? <ActionCommand command={step.command} /> : null}
          </View>
          <AddToInboxButton text={step.text} />
        </View>
      ))}
      {ask ? (
        <View style={[local.question, you.length === 0 && local.first]}>
          <Inline text={ask.text} style={local.action} />
          <View style={local.answers}>
            {ask.options.map((option) => {
              const chosen = answer === option
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chosen, disabled: !send || answer !== null }}
                  testID={`next-steps-answer-${option}`}
                  disabled={!send || answer !== null}
                  onPress={() => {
                    setPicked(option)
                    send?.(option)
                  }}
                  style={({ pressed }) => [local.answer, chosen && local.answerChosen, answer !== null && !chosen && local.answerOff, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[local.answerText, chosen && local.answerTextChosen]}>
                    {chosen ? '✓ ' : ''}
                    {option}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      ) : null}
      {agent.map((step, i) => {
        // "Ask to do this" only when nothing waits on the person, as on the desktop.
        const prompt = stepFollowUp(step, t)
        const done = asked === prompt || followUp === prompt
        return (
          <View key={`a${i}`} style={[shared.row, local.top, forPerson && i === 0 && local.agentFirst]}>
            <Text style={local.agentMark}>↳</Text>
            <Inline text={step} style={[shared.muted, local.agentStep]} />
            {!forPerson && send ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={done ? t('Asked') : t('Ask to do this')}
                testID={`next-steps-ask-${i}`}
                disabled={done}
                hitSlop={10}
                onPress={() => {
                  setAsked(prompt)
                  send(prompt)
                }}
                style={local.askStep}
              >
                <Text style={[local.askStepMark, done && { color: colors.success }]}>{done ? '✓' : '▶'}</Text>
              </Pressable>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/** An action's command: shown to copy and run on the computer; the phone does not run it. */
function ActionCommand({ command }: { command: NextStepCommand }) {
  const [copied, setCopied] = useState(false)
  return (
    <View style={local.command}>
      <Text style={[local.code, local.commandCode]} selectable>
        {command.code}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copied ? t('Copied') : t('Copy command')}
        hitSlop={8}
        style={local.copy}
        onPress={() => {
          void Clipboard.setStringAsync(command.code).then(() => setCopied(true)).catch(() => undefined)
        }}
      >
        <Text style={[shared.muted, copied && local.copied]}>{copied ? t('Copied') : t('Copy')}</Text>
      </Pressable>
    </View>
  )
}

const local = StyleSheet.create({
  nextSteps: { gap: 6 },
  top: { alignItems: 'flex-start' },
  stepNumber: { color: colors.muted, fontWeight: '700' },
  action: { fontWeight: '600' },
  actionBody: { flex: 1, gap: 4 },
  command: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, borderRadius: 6, backgroundColor: colors.background },
  commandCode: { flex: 1, backgroundColor: 'transparent' },
  copy: { paddingHorizontal: space.sm, paddingVertical: space.sm },
  copied: { color: colors.success },
  question: { gap: 2, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 },
  first: { borderTopWidth: 0, paddingTop: 0 },
  quietCard: { backgroundColor: 'transparent' },
  agentFirst: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6 },
  agentMark: { color: colors.muted, fontSize: 12 },
  agentStep: { flex: 1, fontSize: 12 },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 4 },
  answer: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  answerChosen: { borderColor: colors.accent, backgroundColor: colors.accent },
  answerOff: { opacity: 0.5 },
  answerText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  answerTextChosen: { color: colors.accentText },
  askStep: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  askStepMark: { color: colors.muted, fontSize: 11 },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '88%',
    backgroundColor: colors.userBubble,
    borderRadius: 14,
    paddingHorizontal: space.md,
    paddingVertical: space.sm
  },
  steps: { borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  stepsLine: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, paddingVertical: 8, minHeight: 36 },
  stepCount: { fontSize: 13, fontWeight: '600' },
  stepsBody: { paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  italic: { fontStyle: 'italic' },
  tool: { borderRadius: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  toolLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm, paddingVertical: 6 },
  toolMark: { width: 16, textAlign: 'center', fontWeight: '700' },
  toolText: { flex: 1, color: colors.text, fontSize: 13, fontFamily: 'monospace' },
  toolBody: { paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  code: { color: colors.text, fontSize: 12, fontFamily: 'monospace', backgroundColor: colors.background, padding: space.sm, borderRadius: 6 },
  plan: { gap: 6 },
  done: { color: colors.muted, textDecorationLine: 'line-through' },
  notice: { alignItems: 'center', paddingVertical: 2 },
  noticeText: { fontSize: 12, textAlign: 'center' },
  center: { textAlign: 'center' }
})

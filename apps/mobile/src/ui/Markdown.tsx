// A reply drawn from src/lib/markdown.ts: the subset a phone needs to read a turn's result
// (docs/specs/mobile/catch-up-2026-12.md, change 2). Code and tables scroll sideways instead of
// wrapping; web and mail links open in the browser.

import { createContext, memo, useContext } from 'react'
import { Linking, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native'
import type { WorkflowRun } from '@zomfy/protocol'
import { openableUrl, parseBlocks, parseInline, type Block, type Mention } from '../lib/markdown'
import { colors, space } from './theme'

/**
 * Opens what a mention names, where the screen can (docs/specs/mobile/catch-up-2026-12.md, change 7):
 * a thread, a project's card, a workflow run's sheet. A mention it cannot open is drawn but not tappable.
 */
export interface MentionActions {
  canOpen(mention: Mention): boolean
  open(mention: Mention): void
  /** A workflow run the screen knows, for a run's live chip. */
  runOf(runId: string): WorkflowRun | undefined
}

export const MentionContext = createContext<MentionActions | null>(null)

export function Inline({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const mentions = useContext(MentionContext)
  return (
    <Text style={[local.text, style]} selectable>
      {parseInline(text).map((span, i) => {
        if (span.mention) {
          const mention = span.mention
          return mentions?.canOpen(mention) ? (
            <Text key={i} style={local.mention} accessibilityRole="link" onPress={() => mentions.open(mention)}>
              {span.text}
            </Text>
          ) : (
            <Text key={i} style={local.mentionFlat}>{span.text}</Text>
          )
        }
        if (span.code) return <Text key={i} style={local.inlineCode}>{span.text}</Text>
        if (span.url) {
          const url = span.url
          return openableUrl(url) ? (
            <Text key={i} style={local.link} accessibilityRole="link" onPress={() => void Linking.openURL(url).catch(() => undefined)}>
              {span.text}
            </Text>
          ) : (
            <Text key={i} style={local.link}>{span.text}</Text>
          )
        }
        return (
          <Text key={i} style={[span.bold && local.bold, span.italic && local.italic]}>
            {span.text}
          </Text>
        )
      })}
    </Text>
  )
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case 'heading':
      return <Inline text={block.text} style={[local.bold, { fontSize: block.level <= 2 ? 18 : 16 }]} />
    case 'paragraph':
      return <Inline text={block.text} />
    case 'code':
      return (
        <ScrollView horizontal style={local.codeBox} contentContainerStyle={local.codeInner}>
          <Text style={local.code} selectable>
            {block.text}
          </Text>
        </ScrollView>
      )
    case 'table':
      return (
        <ScrollView horizontal style={local.codeBox} contentContainerStyle={local.codeInner}>
          <Text style={local.code} selectable>
            {block.text}
          </Text>
        </ScrollView>
      )
    case 'list':
      return (
        <View style={local.list}>
          {block.items.map((item, i) => (
            <View key={i} style={local.item}>
              <Text style={local.bullet}>{block.ordered ? `${block.start + i}.` : '•'}</Text>
              <Inline text={item} style={{ flex: 1 }} />
            </View>
          ))}
        </View>
      )
    case 'quote':
      return (
        <View style={local.quote}>
          <Inline text={block.text} style={{ color: colors.muted }} />
        </View>
      )
    case 'rule':
      return <View style={local.rule} />
  }
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <View style={local.blocks}>
      {parseBlocks(text).map((block, i) => (
        <BlockView key={i} block={block} />
      ))}
    </View>
  )
})

const local = StyleSheet.create({
  blocks: { gap: space.sm },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  link: { color: colors.accent, textDecorationLine: 'underline' },
  mention: { color: colors.accent, fontWeight: '600', backgroundColor: colors.userBubble },
  mentionFlat: { color: colors.text, fontWeight: '600' },
  inlineCode: { fontFamily: 'monospace', fontSize: 13, backgroundColor: colors.surfaceRaised, color: colors.text },
  codeBox: { backgroundColor: colors.surface, borderRadius: 6, borderWidth: 1, borderColor: colors.border, flexGrow: 0 },
  codeInner: { padding: space.sm },
  code: { color: colors.text, fontFamily: 'monospace', fontSize: 12, lineHeight: 18 },
  list: { gap: 4 },
  item: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  bullet: { color: colors.muted, fontSize: 15, lineHeight: 21, minWidth: 14 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.border, paddingLeft: space.sm },
  rule: { height: 1, backgroundColor: colors.border }
})

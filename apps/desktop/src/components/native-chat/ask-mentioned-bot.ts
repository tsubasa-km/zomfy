import { toast } from 'sonner'
import { getBots } from '@/stores/bots-store'
import { startBotChat } from '@/app/bot-chats'
import { parseBotMention } from '@/lib/bot-mention'
import { t } from '@/i18n/i18n'

/** Whether the draft starts with `@handle` of a known bot (sending it asks that bot, not a new thread). */
export function isBotMention(draft: string): boolean {
  return parseBotMention(draft, getBots().bots ?? []) !== null
}

/**
 * `@handle …` at the start of a draft asks that bot in a new bot chat (linked back to `fromSessionId`
 * when given): the box clears, and if the bot cannot take it the draft goes back and a toast says so.
 * Returns whether the draft was such a mention.
 */
export function askMentionedBot(
  draft: string,
  box: { clear: () => void; restore: (asked: string) => void; fromSessionId?: string }
): boolean {
  const mention = parseBotMention(draft, getBots().bots ?? [])
  if (!mention) return false
  box.clear()
  void startBotChat(mention.bot.id, mention.text || undefined, box.fromSessionId).catch((error: unknown) => {
    box.restore(draft)
    toast.error(t('{name} could not take it', { name: mention.bot.name }), { description: error instanceof Error ? error.message : String(error) })
  })
  return true
}

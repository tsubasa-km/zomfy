import { LEGACY_NEW_CHAT_TITLE, NEW_CHAT_TITLE, mentionsToPlainText } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'

/** A chat's name as this window shows it: one that has not been named yet says so in the window's language. */
export function shownTitle(title: string): string {
  if (title === NEW_CHAT_TITLE || title === LEGACY_NEW_CHAT_TITLE) return t('New thread')
  // A title made before the daemon spelled mentions out still shows them as sigil and label (mention-sigils.md).
  return mentionsToPlainText(title)
}

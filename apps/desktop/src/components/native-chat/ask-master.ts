import { toast } from 'sonner'
import { getMaster } from '@/features/master'
import { openMaster } from '@/app/master-chats'
import { parseMasterMention } from '@/lib/master-mention'
import { t } from '@/i18n/i18n'

/** Whether the draft starts with `@master` and this computer has a Master (sending it asks the Master, not a new thread). */
export function isMasterMention(draft: string): boolean {
  return getMaster().master !== null && parseMasterMention(draft) !== null
}

/**
 * `@master …` at the start of a draft asks the Master in its one conversation, as a turn there
 * linked back to `fromSessionId` when given, and shows the conversation: the box clears, and if the
 * Master cannot take it the draft goes back and a toast says so. Returns whether the draft was such
 * a mention.
 */
export function askMaster(draft: string, box: { clear: () => void; restore: (asked: string) => void; fromSessionId?: string }): boolean {
  const master = getMaster().master
  const mention = master ? parseMasterMention(draft) : null
  if (!master || !mention) return false
  box.clear()
  void openMaster(mention.text || undefined, box.fromSessionId).catch((error: unknown) => {
    box.restore(draft)
    toast.error(t('{name} could not take it', { name: master.name }), { description: error instanceof Error ? error.message : String(error) })
  })
  return true
}

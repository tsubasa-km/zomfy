import { registerKeybindingDefinitions } from '@/keybindings/keybinding-definitions'
import { registerCommandHandler } from '@/keybindings/keybinding-registry'
import { getThreads } from '@/features/threads'
import { forkChat } from '@/chat-actions'
import { t } from '@/i18n/i18n'
import { frontTab } from '@/lib/front-tab'

/** Chat commands for the palette and shortcuts editor; they act on the active workspace's chat tab. */
export function installChatCommands(): void {
  registerKeybindingDefinitions([
    {
      id: 'chat.fork',
      title: t('Fork Thread'),
      group: 'Thread',
      keywords: ['fork', 'branch', 'copy', 'duplicate', 'conversation', 'session'],
      defaultBindings: []
    }
  ])
  registerCommandHandler('chat.fork', () => {
    const threads = getThreads()
    const front = frontTab()
    const tabId = front.folderId ? (front.tabId ?? undefined) : undefined
    // The action reports an unavailable fork in the transcript.
    if (tabId && threads.some((s) => s.id === tabId)) void forkChat(tabId)
  })
}

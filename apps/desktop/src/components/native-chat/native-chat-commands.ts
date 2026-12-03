import { registerKeybindingDefinitions } from '@/keybindings/keybinding-definitions'
import { registerCommandHandler } from '@/keybindings/keybinding-registry'
import { getState } from '@/session-store'
import { getThreads } from '@/features/threads'
import { forkChat } from '@/chat-actions'
import { t } from '@/i18n/i18n'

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
    const state = getState()
    const threads = getThreads()
    const tabId = state.activeWorkspaceId ? state.activeSessionByWorkspace[state.activeWorkspaceId] : undefined
    // A non-Claude chat gets the reason as a notice in its transcript (forkChat says why).
    if (tabId && threads.some((s) => s.id === tabId)) void forkChat(tabId)
  })
}

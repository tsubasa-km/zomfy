// Running a quick command (docs/specs/agents-only-as-chats.md): a terminal command types into a
// terminal; an agent command starts a chat thread with its chat agent in the tools' folder and sends
// its prompt. It reaches terminals and threads, so it is a coordinator here.

import { toast } from 'sonner'
import { isChatAgentId, isGuardedChatAgent } from '@zomfy/protocol'
import { createSession } from '@/features/threads'
import { sendPrompt } from '@/app/thread-actions'
import { runTerminalCommandInNewTab, typeTerminalCommand, type RunnableQuickCommand } from '@/lib/quick-commands'
import { t } from '@/i18n/i18n'

type AgentCommand = Extract<RunnableQuickCommand, { action: 'agent-prompt' }>

/** A new chat thread with the command's chat agent in `folderId`, in front, given its prompt. */
async function startAgentThread(folderId: string, command: AgentCommand): Promise<void> {
  // The lists grey these out; a stale click still starts nothing.
  if (!isChatAgentId(command.agent) || isGuardedChatAgent(command.agent)) return
  try {
    const sessionId = await createSession(folderId, command.agent)
    await sendPrompt(sessionId, command.prompt)
  } catch (error) {
    toast.error(t('Could not start the thread'), { description: error instanceof Error ? error.message : String(error) })
  }
}

/** A terminal's right-click menu: a terminal command goes to that terminal; an agent command starts its thread. */
export function runQuickCommandInTerminal(terminalId: string, folderId: string, command: RunnableQuickCommand): void {
  if (command.action === 'agent-prompt') void startAgentThread(folderId, command)
  else typeTerminalCommand(terminalId, command)
}

/** The quick commands menu, the `+` quick pick and the pins: a terminal command in a fresh tab, an agent command its thread. */
export function runQuickCommandInNewTab(folderId: string, command: RunnableQuickCommand): void {
  if (command.action === 'agent-prompt') void startAgentThread(folderId, command)
  else runTerminalCommandInNewTab(folderId, command)
}

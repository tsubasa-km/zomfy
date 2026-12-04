// What a workspace the person just made starts with, brought to the front: a chat, a terminal or the
// workspace itself. It reaches threads, terminals and the layout, so it is a coordinator here rather
// than code in the dialog that made the workspace.

import type { ChatAgentId, CreateWorkspaceResult } from '@zomfy/protocol'
import { createSession } from '@/daemon-connection'
import { sendPrompt } from '@/app/thread-actions'
import { selectTerminal } from '@/session-store'
import { selectWorkspace } from '@/app/thread-navigation'

/**
 * Its chat with `agent` (given `prompt` as the first message), else its setup terminal, else the offer
 * to start a chat there.
 */
export async function showNewWorkspace(workspace: Pick<CreateWorkspaceResult, 'id' | 'setupTerminalId'>, agent: ChatAgentId | 'none', prompt: string): Promise<void> {
  if (agent !== 'none') {
    const sessionId = await createSession(workspace.id, agent)
    if (prompt.trim()) void sendPrompt(sessionId, prompt.trim())
  } else if (workspace.setupTerminalId) {
    selectTerminal(workspace.setupTerminalId)
  } else {
    selectWorkspace(workspace.id)
  }
}

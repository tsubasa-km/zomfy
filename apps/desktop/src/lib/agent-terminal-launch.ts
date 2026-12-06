import type { TuiAgentId } from '@zomfy/protocol'
import { createTerminal } from '@/daemon-connection'

/** Starts an agent CLI in a new terminal tab of the workspace, as Orca's launchAgentInNewTab. */
export function launchAgentTerminal(folderId: string, agent: TuiAgentId, prompt?: string): Promise<string> {
  return createTerminal(folderId, undefined, { agent, ...(prompt?.trim() ? { prompt } : {}) })
}

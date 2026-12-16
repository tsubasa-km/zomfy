import type * as acp from '@agentclientprotocol/sdk'
import type { PromptOrigin, SessionInfo, TurnEndMeta, TurnResumeKind } from '@zomfy/protocol'
import type { HostAddress } from '@/daemon/hosts'
export type ChatImage = { mimeType: string; data: string }

export type ThreadItem =
  | { kind: 'user'; text: string; messageId?: string; images?: ChatImage[]; resumed?: TurnResumeKind; origin?: PromptOrigin }
  | { kind: 'agent'; text: string }
  | { kind: 'thought'; text: string }
  | { kind: 'notice'; text: string; severity?: string; turnEnd?: TurnEndMeta; runId?: string }
  | { kind: 'compaction'; id: string; status: string }
  | {
      kind: 'tool'
      id: string
      title: string
      toolKind: acp.ToolKind
      /** An ACP ToolCallStatus, or STOPPED_TOOL (stopped-tools.ts). */
      status: string
      input: unknown
      output: string
      /** Images the tool returned (a screenshot, an image it read). */
      images?: ChatImage[]
      /** Claude's tool name (TodoWrite, Task, Edit…), when the daemon reports it. */
      toolName?: string
      /** The Task call whose subagent made this call. */
      parentId?: string | null
    }
  | {
      kind: 'permission'
      requestId: string
      title: string
      /** The tool call's input (an ExitPlanMode plan, a command). */
      input?: unknown
      /** The tool asking, as the agent names it (absent from agents that do not say). */
      toolName?: string
      options: acp.PermissionOption[]
      /** The asker leads with the refusal (PERMISSION_ASK_META.rejectFirst): its reject option comes first. */
      rejectFirst?: boolean
      /** The picked option's id, EXPIRED_APPROVAL, or null while it waits. */
      chosen: string | null
      /** The person's answers, when the ask was an agent's questions (AskUserQuestion). */
      answers?: Record<string, string>
    }

/** A thread as its daemon reports it, tagged with the host that runs it. */
export interface ThreadRecord extends Omit<SessionInfo, 'folderId'> {
  hostId: HostAddress
  folderId: string
}

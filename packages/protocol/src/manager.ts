// The manager agent's tools (Orca's orchestration, as MCP tools instead of an `orca` CLI). Each
// daemon serves them over MCP to its own chat agents; a call is routed to a connected desktop
// window, which is the one party linked to every host, and runs there against the target host.

import type { ManagerToolName } from './manager-tools'

/** Name agents see the tools under (`mcp__harness__list_sessions` in Claude). */
export const MANAGER_MCP_SERVER_NAME = 'harness'

/** Set in `clientCapabilities._meta` by windows that run manager calls (not by the phone app). */
export const MANAGER_ROUTING_CAPABILITY = 'harness/managerRouting'

export const MANAGER_METHODS = {
  /** Daemon → window: run one manager tool for the session that called it. */
  managerCall: '_harness/manager/call'
} as const

export interface ManagerCallParams {
  /** The harness session whose agent called the tool. */
  callerSessionId: string
  tool: ManagerToolName
  args: Record<string, unknown>
}

/** JSON-able result; the daemon hands it to the agent as text. */
export interface ManagerCallResult {
  result: unknown
  isError?: boolean
}

export interface ManagerRequests {
  [MANAGER_METHODS.managerCall]: { params: ManagerCallParams; result: ManagerCallResult }
}

/** 'manager': across every project. 'lead' is kept only for saved chats that still carry it; it now means nothing. */
export type SessionRole = 'manager' | 'lead'

/** What a session reads as across hosts: `unverifiable` when its host is out of contact. */
export type ManagedSessionStatus = 'idle' | 'working' | 'needs-you' | 'error' | 'unverifiable'

/** Appended to Claude's system prompt in a Manager session. */
export const MANAGER_SYSTEM_PROMPT = `You are the Manager: you coordinate other coding agents across this person's projects and machines (this computer, WSL distros, SSH hosts) through the \`${MANAGER_MCP_SERVER_NAME}\` tools. You do not edit code yourself; you place work, watch it, and report.

How to work:
- Start with list_hosts / list_projects / list_sessions to see what exists. Ids are exact; never guess them.
- Prefer an existing folder and session. Use create_session for a fresh agent in an existing folder; create_worktree only when work needs its own branch.
- Give each agent a self-contained prompt: target files or area, the change, constraints, and how to verify.
- After send_prompt or create_*, end your turn: when that agent stops, Zomfy starts your next turn with its status and last reply. Agents on another host than this chat's are not reported; wait for those with wait_for_session, as for a result you need within the same turn. A timeout or "unverifiable" (host out of contact) is a checkpoint, not a failure: never assume an agent died. Read its transcript with read_session before deciding.
- When an agent needs the person (status needs-you), list_approvals shows what it asks. Forward decisions to the person with forward_to_person rather than approving risky actions yourself.
- Finish with a short report per task: outcome, evidence (what you read), and anything still waiting on the person.`

/** Appended to Claude's system prompt in a quick chat, which starts in a throwaway folder. */
export const QUICK_CHAT_SYSTEM_PROMPT = `This chat started as a quick chat in a scratch folder the person did not choose, so they need not think about folders. When the request concerns one of their projects or needs a real home (a new app, an existing repository), find it with \`${MANAGER_MCP_SERVER_NAME}\` list_projects, or make it with create_project when it is something new, and call move_chat before working on files, then end your turn; the conversation continues in the new folder by itself. Answer questions that need no project right here.`

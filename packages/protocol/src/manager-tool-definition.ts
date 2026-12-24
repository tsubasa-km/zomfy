// The shape of one harness tool as agents see it.

interface JsonSchemaObject {
  type: 'object'
  properties: Record<string, unknown>
  required?: string[]
}

export interface ManagerToolDefinition {
  name: string
  description: string
  inputSchema: JsonSchemaObject
  /** Only reads or waits: auto-allowed without asking the person. */
  readOnly: boolean
  /** Part of the manager's job: auto-allowed in a Manager session, asked elsewhere. */
  managerAllowed?: boolean
  /** Changes only where the calling chat runs: auto-allowed in every chat. */
  selfOnly?: boolean
  /** Offered only to a workflow step's session, and served by the daemon running the step. */
  stepOnly?: boolean
  /** Served by the chat's own daemon, and offered only to the chats it says may use it. */
  daemonOffered?: boolean
}

export const str = (description: string) => ({ type: 'string', description })

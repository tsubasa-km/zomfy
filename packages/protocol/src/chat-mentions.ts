// How a mention is written in a message, shared by the desktop (which draws chips), the daemon
// (which expands a person's mentions for the agent) and the harness tools (which hand agents the
// ready text). docs/specs/thread-and-project-mentions.md, docs/specs/workflows-in-chat.md.

/** A name or title as one word: whitespace, `%`, `@`, `#` and backticks percent-encoded. */
export function encodeMentionName(name: string): string {
  return name.replace(/[\s%@`#]/g, (c) => encodeURIComponent(c))
}

/** A workflow's mention, without the space after it. */
export function workflowMention(name: string, workflowId: string): string {
  return `@workflow:${encodeMentionName(name)}#${workflowId}`
}

/** A workflow run's mention (named by its workflow), without the space after it. */
export function runMention(workflowName: string, runId: string): string {
  return `@run:${encodeMentionName(workflowName)}#${runId}`
}

/** Appended to a chat's instructions: how an agent writes the mentions Zomfy draws as chips. Fixed text, so the prompt cache holds. */
export const MENTION_HINT = `Zomfy draws these mentions in your replies as chips the person can click: \`@project:<name>\`, \`@thread:<title>#<session id>\`, \`@workflow:<name>#<workflow id>\`, \`@run:<workflow name>#<run id>\` (a live card of the run: its steps and state, and Answer, Stop, Resume), \`@file:<path from your folder>\`, \`@mcp:<server>\`. In names, percent-encode spaces, %, @, # and backticks (%20, %25, %40, %23, %60). The harness tools give the ready text in a \`mention\` field. Write a mention as plain text, not in backticks or a link. Name a workflow run by its mention, never by a bare id: the person cannot see run ids.`

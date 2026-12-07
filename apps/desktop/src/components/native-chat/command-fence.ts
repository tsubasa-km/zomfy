import type { NextStepCommand } from '@zomfy/protocol'

/** A command as a Markdown fence in its shell, fenced longer than any backtick run inside it. */
export function commandFence(command: NextStepCommand): string {
  const longest = Math.max(2, ...(command.code.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${command.shell}\n${command.code}\n${fence}`
}

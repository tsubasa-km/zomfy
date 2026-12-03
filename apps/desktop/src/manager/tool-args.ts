// Reading a manager tool call's arguments, and the error a tool answers with when they are wrong.

/** A tool call the manager agent got wrong: its message goes back to the agent as the tool's answer. */
export class ToolError extends Error {}

export function optString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function reqString(args: Record<string, unknown>, key: string): string {
  const value = optString(args, key)
  if (!value) throw new ToolError(`${key} is required`)
  return value
}

export function reqStringArray(args: Record<string, unknown>, key: string): string[] {
  const value = args[key]
  const list = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : typeof value === 'string' ? [value] : []
  if (list.length === 0) throw new ToolError(`${key} needs at least one id`)
  return list
}

export function clamp(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}… (${text.length - max} more chars)` : text
}

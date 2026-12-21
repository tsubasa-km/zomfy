// `@master …` at the very start of a prompt asks the Master in a new Master chat
// (docs/specs/master/overview.md#how-the-person-talks-to-it). Anywhere else, `@` is a file mention.

const LEADING_MASTER = /^@master(?=\s|$)/i

/** The words a prompt asks the Master; null when the prompt does not start with `@master`. */
export function parseMasterMention(text: string): { text: string } | null {
  const match = LEADING_MASTER.exec(text.trimStart())
  if (!match) return null
  return { text: text.trimStart().slice(match[0].length).trim() }
}

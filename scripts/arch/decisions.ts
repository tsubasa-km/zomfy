// Accepted decisions: the only thing an exception to an architecture rule may point at
// (docs/decisions/refactor-rule-tightening.md). A decision is accepted when its file exists under
// docs/decisions/, its frontmatter says `type: Decision` and `status: stable`, and its "# Decision"
// section starts with "Accepted <YYYY-MM-DD>".

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')

/** Null when `path` names an accepted decision, else why it does not. */
export function decisionProblem(path: string): string | null {
  if (!/^docs\/decisions\/[a-z0-9-]+\.md$/.test(path)) return `${path} is not a file in docs/decisions/`
  const file = join(ROOT, path)
  if (!existsSync(file)) return `${path} does not exist`
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
  if (!/^type:\s*Decision\s*$/m.test(front)) return `${path} is not a Decision`
  if (!/^status:\s*stable\s*$/m.test(front)) return `${path} is not stable`
  const section = /^# Decision\s*\n+([^\n]*)/m.exec(text)?.[1] ?? ''
  if (!/^Accepted \d{4}-\d{2}-\d{2}\b/.test(section)) return `${path} has no "Accepted <date>" decision`
  return null
}

/** The decisions a file names in `// arch-exception: docs/decisions/<file>.md` comments. */
export function exceptionRefs(text: string): string[] {
  return [...text.matchAll(/\/\/\s*arch-exception:\s*(\S+)/g)].map((m) => m[1]!)
}

// Claude's command moved from the host settings into Claude's launch settings, where every other
// agent's command is (docs/specs/per-agent-settings.md): `settings.json`'s `claudeExecutablePath`
// becomes `chat-agents.json`'s `claude.command`, once, and the old key is removed. Nothing reads the
// old key afterwards.

import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type Json = Record<string, unknown>

// The old key, by its stored name.
const OLD_KEY = 'claudeExecutablePath'

async function readJson(path: string): Promise<Json | null> {
  const text = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  return text === null ? null : (JSON.parse(text) as Json)
}

/** Writes through a temporary file, so a crash leaves the old file or the new one, never half of one. */
async function writeJson(path: string, value: Json, mode?: number): Promise<void> {
  const temporary = `${path}.${crypto.randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2), mode === undefined ? undefined : { mode })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined)
  }
}

/**
 * The launch settings with Claude's command set from the old host setting. The old setting wins over
 * a `claude.command` already there: it was the one Claude ran, and nothing read the other.
 */
export function claudeCommandMoved(launch: Json, path: string): Json {
  const claude = (launch.claude ?? {}) as Json
  return { ...launch, claude: { ...claude, env: claude.env ?? {}, command: path } }
}

/** Moves `claudeExecutablePath` once; a home without it is left as it is. */
export async function migrateClaudeCommand(home: string, log: (line: string) => void): Promise<void> {
  const settingsPath = join(home, 'settings.json')
  const settings = await readJson(settingsPath)
  if (!settings || !(OLD_KEY in settings)) return
  const { [OLD_KEY]: old, ...rest } = settings
  const path = typeof old === 'string' ? old.trim() : ''
  if (path) {
    const launchPath = join(home, 'chat-agents.json')
    // Launch settings hold API keys: owner-only, as chat-agent-launch-settings.ts writes them.
    await writeJson(launchPath, claudeCommandMoved((await readJson(launchPath)) ?? {}, path), 0o600)
    log(`Claude's command ${path} moved from settings.json to chat-agents.json`)
  }
  await writeJson(settingsPath, rest)
}

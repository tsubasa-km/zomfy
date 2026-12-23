import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SaveChatAttachmentParams } from '@zomfy/protocol'
import { HARNESS_HOME } from './harness-home.ts'
import { log } from './log.ts'

/** Snapshots messages mention (terminal screens, chat transcripts); Claude may read them without asking. */
export const CHAT_ATTACHMENT_DIR = join(HARNESS_HOME, 'attachments')
/** Old enough that the chat has moved on; a deleted chat takes its snapshots with it sooner. */
const ATTACHMENT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

/** Deletes snapshots past their age, so mentions never pile up on the host's disk. */
export async function pruneChatAttachments(): Promise<void> {
  const cutoff = Date.now() - ATTACHMENT_MAX_AGE_MS
  const names = await readdir(CHAT_ATTACHMENT_DIR, { recursive: true }).catch(() => [])
  let removed = 0
  for (const name of names) {
    if (!name.endsWith('.txt')) continue
    const path = join(CHAT_ATTACHMENT_DIR, name)
    const info = await stat(path).catch(() => null)
    if (info && info.mtimeMs < cutoff) {
      await rm(path, { force: true })
      removed += 1
    }
  }
  if (removed > 0) log(`removed ${removed} chat attachment snapshot(s) older than 30 days`)
}

/**
 * Writes the snapshot as `<chat>/<kind>/<source id>/<time>-<title>.txt`; the client reads kind,
 * source and title back out of the mention. Plain folders: Markdown and Claude's path checks both
 * read characters like `~` as something else. Returns the path.
 */
export async function saveChatAttachment(p: SaveChatAttachmentParams): Promise<string> {
  if (!/^[\w-]+$/.test(p.sessionId) || !/^[\w:.-]+$/.test(p.sourceId)) throw new Error('Invalid id')
  if (p.kind !== 'terminal' && p.kind !== 'chat') throw new Error('Invalid attachment kind')
  const dir = join(CHAT_ATTACHMENT_DIR, p.sessionId, p.kind, p.sourceId.replace(/:/g, '-'))
  await mkdir(dir, { recursive: true })
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  // Characters no file name may hold, or that Markdown reads as formatting, are left out: a command
  // keeps its words. Spaces become `_` (spaces again on the chip).
  const slug = p.title.replace(/[\\/:*?"<>|%~`[\]_]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 60) || p.kind
  const path = join(dir, `${stamp}-${slug}.txt`)
  await writeFile(path, p.text.endsWith('\n') ? p.text : `${p.text}\n`, 'utf8')
  return path
}

const ATTACHMENT_MENTION = /@(\S*?[\\/]attachments[\\/][\w-]+[\\/](?:terminal|chat)[\\/][\w.-]+[\\/]\d{14}-\S+?\.txt)(?=\s|$)/g

/**
 * Claude Code inlines every @-mentioned file into the prompt; a snapshot is instead named as a
 * path the agent reads only as far as it needs. The transcript keeps the mention (a chip).
 */
export function deferAttachmentMentions(text: string): string {
  return text.replace(ATTACHMENT_MENTION, (_, path: string) => {
    const kind = /[\\/]chat[\\/]/.test(path) ? 'another chat' : 'a terminal'
    return `\`${path}\` (saved from ${kind}; read what you need)`
  })
}

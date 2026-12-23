import { afterAll, expect, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { CHAT_ATTACHMENT_DIR, saveChatAttachment } from './chat-attachment-files.ts'

const sessionId = `attachment-test-${crypto.randomUUID()}`
afterAll(() => rm(join(CHAT_ATTACHMENT_DIR, sessionId), { recursive: true, force: true }))

const nameFor = async (title: string) => basename(await saveChatAttachment({ sessionId, kind: 'terminal', sourceId: 't1', title, text: 'x' })).replace(/^\d{14}-/, '')

test("an attachment's name keeps a command's words and leaves out what no file name may hold", async () => {
  expect(await nameFor('1..60 | % { "line $_ 日本語" }')).toBe('1..60_{_line_$_日本語_}.txt')
  expect(await nameFor('bun test')).toBe('bun_test.txt')
  expect(await nameFor(' | ')).toBe('terminal.txt')
})

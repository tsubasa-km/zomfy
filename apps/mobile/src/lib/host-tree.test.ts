import { describe, expect, test } from 'bun:test'
import type { Folder, SessionInfo } from '@zomfy/protocol'
import { folderLabel, projectLabel, visibleChat } from './host-tree'

const chat = (extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id: 'c',
  projectId: null,
  agent: 'claude',
  options: { model: null, permissionMode: 'default', effort: null },
  folderId: 'main',
  cwd: '/',
  title: 'c',
  status: 'idle',
  createdAt: 0,
  turnStartedAt: null,
  ...extra
})

describe('host lists', () => {
  test('archived chats, workflow steps and chats in no folder are left out', () => {
    expect(visibleChat(chat())).toBe(true)
    expect(visibleChat(chat({ archived: true }))).toBe(false)
    expect(visibleChat(chat({ origin: 'workflow' }))).toBe(false)
    expect(visibleChat(chat({ folderId: null }))).toBe(false)
  })

  test('names: the display name first', () => {
    expect(projectLabel({ id: 'p', name: 'zomfy', path: '/', kind: 'git', displayName: 'Zomfy' })).toBe('Zomfy')
    const folder: Folder = { id: 'f', projectId: 'p', name: 'wt-1', path: '/', branch: 'feat/x', isPrimary: false, createdAt: 0 }
    expect(folderLabel(folder)).toBe('feat/x')
    expect(folderLabel({ ...folder, branch: null })).toBe('wt-1')
  })
})

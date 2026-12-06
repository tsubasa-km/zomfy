import { expect, test } from 'bun:test'
import { folderLayout, folderList, folderValues } from '../src/shared/persistence/folder-rename.ts'

// The window's stored state from before R3 names a folder `workspaceId`; it is rewritten once to `folderId`.

test('the window layout: each editor tab names its folder folderId, the rest is kept', () => {
  const stored = { frontTabByKey: { w: 't' }, editorTabs: [{ id: 'e', 'workspaceId': 'w', kind: 'file', path: 'a' }] }
  const next = folderLayout(stored)!
  expect(next).toEqual({ frontTabByKey: { w: 't' }, editorTabs: [{ id: 'e', kind: 'file', path: 'a', folderId: 'w' }] })
  expect(folderLayout(next)).toBeNull()
  expect(folderLayout({ frontTabByKey: {} })).toBeNull()
})

test('panel and browser tabs: each names its folder folderId', () => {
  const next = folderList([{ id: 'p', 'workspaceId': 'w', panel: 'files' }])!
  expect(next).toEqual([{ id: 'p', panel: 'files', folderId: 'w' }])
  expect(folderList(next)).toBeNull()
})

test('start tabs by id and review notes by folder: each record names its folder folderId', () => {
  const start = folderValues({ s1: { 'workspaceId': null, project: null } })!
  expect(start).toEqual({ s1: { project: null, folderId: null } })
  const notes = folderValues({ w: [{ id: 'n', 'workspaceId': 'w', text: 'x' }] })!
  expect(notes).toEqual({ w: [{ id: 'n', text: 'x', folderId: 'w' }] })
  expect(folderValues(notes)).toBeNull()
})

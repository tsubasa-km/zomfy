import { describe, expect, test } from 'bun:test'
import type { FolderInspection } from '@zomfy/protocol'
import { actionFor, isFolderPath, isRepositoryUrl, readEntry, takeUrl } from '../src/lib/new-project-form.ts'

// docs/specs/projects-by-name.md, the table under "The dialog".

const fields = (over: Partial<{ name: string; folder: string; url: string | null }>) => ({ name: '', folder: '', url: null, ...over })
const found = (over: Partial<FolderInspection>): FolderInspection => ({
  path: 'C:\\dev\\app',
  exists: true,
  kind: 'folder',
  remote: null,
  hasRemote: false,
  nestedRepos: [],
  empty: false,
  projectId: null,
  ...over
})

test('what is a repository URL, and what a path', () => {
  for (const url of ['https://github.com/o/r', 'https://github.com/o/r.git', 'ssh://git@host/o/r', 'git@github.com:o/r.git', 'file:///srv/r.git']) expect(isRepositoryUrl(url)).toBe(true)
  for (const text of ['app', 'https://', 'https://github.com', 'C:\\dev\\app', '見積ツール', 'me@home']) expect(isRepositoryUrl(text)).toBe(false)
  for (const path of ['~', '~/src/app', '/srv/app', 'C:\\dev\\app', 'c:/dev/app', '\\\\server\\share']) expect(isFolderPath(path)).toBe(true)
  for (const text of ['app', 'a/b', '.config', '~app']) expect(isFolderPath(text)).toBe(false)
})

describe('a folder name', () => {
  const entry = readEntry(fields({ name: '見積ツール', folder: 'estimate-tool' }), 'C:\\dev')

  test('goes under the Projects folder; the Name never makes one', () => {
    expect(entry).toEqual({ kind: 'named', url: null, path: 'C:\\dev\\estimate-tool', problem: null })
    expect(readEntry(fields({ name: '見積ツール' }), 'C:\\dev')).toEqual({ kind: 'none' })
    expect(actionFor({ kind: 'none' }, undefined).possible).toBe(false)
  })

  test('creates where nothing or an empty folder is, opens one with files or a project', () => {
    expect(actionFor(entry, found({ exists: false }))).toEqual({ action: 'create', possible: true })
    expect(actionFor(entry, found({ empty: true }))).toEqual({ action: 'create', possible: true })
    expect(actionFor(entry, found({}))).toEqual({ action: 'open', possible: true })
    expect(actionFor(entry, found({ empty: true, projectId: 'p' }))).toEqual({ action: 'open', possible: true })
  })

  test('is held to what a folder may be called', () => {
    const wrong = readEntry(fields({ folder: 'a?b' }), 'C:\\dev')
    expect(wrong).toMatchObject({ problem: 'character', path: null })
    expect(actionFor(wrong, undefined).possible).toBe(false)
  })
})

describe('a repository URL', () => {
  const url = 'https://github.com/o/storefront.git'

  test('in Name leaves Name empty and fills Folder', () => {
    expect(takeUrl(fields({ name: url }))).toEqual({ name: '', folder: 'storefront', url })
    expect(takeUrl(fields({ name: url, folder: 'shop' })).folder).toBe('shop')
  })

  test('in Folder gives way to the repository name and leaves a typed Name', () => {
    expect(takeUrl(fields({ name: 'Shop', folder: url }))).toEqual({ name: 'Shop', folder: 'storefront', url })
  })

  test('clones into the Projects folder, before it is taken out of the field too, never into what exists', () => {
    const entry = readEntry(fields({ name: url }), '/home/me/projects')
    expect(entry).toEqual({ kind: 'clone', url, path: '/home/me/projects/storefront', problem: null })
    expect(actionFor(entry, found({ exists: false }))).toEqual({ action: 'clone', possible: true })
    expect(actionFor(entry, found({}))).toEqual({ action: 'clone', possible: false })
    expect(actionFor(readEntry(fields({ url }), '/home/me/projects'), undefined).possible).toBe(false)
  })
})

test('a path is opened where it is, unless nothing is there', () => {
  const entry = readEntry(fields({ folder: '~/src/app' }), 'C:\\dev')
  expect(entry).toEqual({ kind: 'path', path: '~/src/app' })
  expect(actionFor(entry, undefined)).toEqual({ action: 'open', possible: true })
  expect(actionFor(entry, found({ exists: false })).possible).toBe(false)
})

import { describe, expect, test } from 'bun:test'
import { folderKey, projectParents } from '../src/lib/projects-folder-suggestions.ts'

// docs/specs/projects-by-name.md: the Projects folder's suggestions in Settings › Hosts.

describe('the parents offered as the Projects folder', () => {
  test('the one with most projects first; parents of one project are left out', () => {
    expect(projectParents(['C:\\dev\\a', 'C:\\dev\\b', 'c:/dev/c', 'D:\\work\\x', 'D:\\work\\y', 'C:\\old\\z'], '')).toEqual(['C:\\dev', 'D:\\work'])
  })

  test('with single projects only, their parents are offered', () => {
    expect(projectParents(['/home/me/src/app'], '')).toEqual(['/home/me/src'])
  })

  test('the folder already set is not offered again, however it is written', () => {
    expect(projectParents(['C:\\dev\\a', 'C:\\dev\\b'], 'c:/Dev/')).toEqual([])
    expect(projectParents(['/srv/a', '/srv/b'], '/SRV')).toEqual(['/srv'])
  })

  test('a drive, a share or the root is no suggestion', () => {
    expect(projectParents(['C:\\app', '/app', '\\\\nas\\share\\app'], '')).toEqual([])
  })

  test('three at most', () => {
    expect(projectParents(['/a/b/1', '/c/d/1', '/e/f/1', '/g/h/1'], '')).toHaveLength(3)
  })

  test('Windows paths compare without case, others with it', () => {
    expect(folderKey('C:/Dev/')).toBe(folderKey('c:\\dev'))
    expect(folderKey('/Dev')).not.toBe(folderKey('/dev'))
  })
})

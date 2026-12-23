import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkProjectsFolder, expandHome } from './projects-folder.ts'

// docs/specs/projects-by-name.md, "The Projects folder of each host".

let root: string
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'projects-folder-')))
  await mkdir(join(root, 'dev'))
  await writeFile(join(root, 'notes.txt'), 'x')
})
afterAll(() => rm(root, { recursive: true, force: true }))

describe('the Projects folder as it is set', () => {
  test('nothing typed is the default', async () => {
    expect(await checkProjectsFolder('')).toBeUndefined()
    expect(await checkProjectsFolder('  ')).toBeUndefined()
    expect(await checkProjectsFolder(null)).toBeUndefined()
  })

  test('an existing folder is kept, spaces and a final separator dropped', async () => {
    expect(await checkProjectsFolder(` ${join(root, 'dev')}/ `)).toBe(join(root, 'dev'))
  })

  test('~ is expanded', async () => {
    expect(await checkProjectsFolder('~')).toBe(homedir())
    expect(expandHome('~/projects')).toBe(join(homedir(), 'projects'))
  })

  test('one that does not exist yet passes and is not made', async () => {
    const later = join(root, 'later', 'deeper')
    expect(await checkProjectsFolder(later)).toBe(later)
    expect(existsSync(join(root, 'later'))).toBe(false)
  })

  test('a relative path, a file and a folder below a file are refused with the reason', async () => {
    await expect(checkProjectsFolder('dev')).rejects.toThrow('Enter a full path')
    await expect(checkProjectsFolder(join(root, 'notes.txt'))).rejects.toThrow('is a file, not a folder')
    await expect(checkProjectsFolder(join(root, 'notes.txt', 'below'))).rejects.toThrow('is a file, not a folder')
  })

  test.if(process.platform === 'win32')('on Windows a path needs its drive, and a name Windows takes', async () => {
    await expect(checkProjectsFolder('/dev')).rejects.toThrow('Enter a full path')
    await expect(checkProjectsFolder('C:dev')).rejects.toThrow('Enter a full path')
    await expect(checkProjectsFolder('C:\\what?')).rejects.toThrow('cannot hold')
  })
})

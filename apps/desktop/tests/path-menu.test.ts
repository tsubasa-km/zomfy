import { describe, expect, test } from 'bun:test'
import { pathMenuItems, pathMenuTarget } from '../src/lib/path-menu.ts'

// docs/specs/path-link-menu.md: which of the file tree's path items a path in a chat offers.

const folders = [
  { id: 'win', path: 'C:\\dev\\app', hostId: 'local' },
  { id: 'wt', path: 'C:\\dev\\app-fix', hostId: 'local' },
  { id: 'wsl', path: '/home/me/repo', hostId: 'wsl:Ubuntu' },
  { id: 'ssh', path: '/srv/site', hostId: 'ssh:me@box' },
  { id: 'mac', path: '/Users/me/app', hostId: 'local' }
]

function items(path: string, options: { folderId?: string | null; chatFolder?: string | null; isDir?: boolean; localIsWindows?: boolean } = {}) {
  return pathMenuItems(
    pathMenuTarget({
      path,
      isDir: options.isDir ?? false,
      folderId: options.folderId === undefined ? 'win' : options.folderId,
      chatFolder: options.chatFolder ?? null,
      folders,
      localIsWindows: options.localIsWindows ?? true
    })
  )
}

describe('a path in the chat’s workspace', () => {
  test('offers every item, the full path and the one relative to the workspace', () => {
    expect(items('src/a.ts')).toEqual({ copyPath: 'C:\\dev\\app\\src\\a.ts', copyRelativePath: 'src/a.ts', openDefault: 'local', reveal: 'local' })
    expect(items('C:\\dev\\app\\src\\a.ts').copyRelativePath).toBe('src/a.ts')
  })

  test('copies the relative path from the chat’s own folder when it runs below the root', () => {
    // The caller has made the path root-relative, as a click does.
    expect(items('docs/x.md', { chatFolder: 'packages/web' }).copyRelativePath).toBe('../../docs/x.md')
    expect(items('packages/web/src/a.ts', { chatFolder: 'packages/web' }).copyRelativePath).toBe('src/a.ts')
  })

  test('a folder is not handed to a default app, but is shown and copied', () => {
    expect(items('src', { isDir: true })).toEqual({ copyPath: 'C:\\dev\\app\\src', copyRelativePath: 'src', openDefault: null, reveal: 'local' })
  })
})

describe('a path outside the chat’s workspace', () => {
  test('in another workspace of the host: no relative path, the rest works', () => {
    expect(items('C:\\dev\\app-fix\\b.ts')).toEqual({ copyPath: 'C:\\dev\\app-fix\\b.ts', copyRelativePath: null, openDefault: 'local', reveal: 'local' })
  })

  test('a Windows path outside every workspace is this computer’s', () => {
    expect(items('C:\\Temp\\out.png')).toEqual({ copyPath: 'C:\\Temp\\out.png', copyRelativePath: null, openDefault: 'local', reveal: 'local' })
  })

  test('a POSIX path from a chat on this Windows computer cannot be opened, only copied', () => {
    expect(items('/tmp/out.png')).toEqual({ copyPath: '/tmp/out.png', copyRelativePath: null, openDefault: null, reveal: null })
  })

  test('a POSIX path on a computer that is not Windows is its own', () => {
    expect(items('/tmp/out.png', { folderId: 'mac', localIsWindows: false })).toEqual({ copyPath: '/tmp/out.png', copyRelativePath: null, openDefault: 'local', reveal: 'local' })
  })

  test('a relative path that leaves the workspace, or one with no workspace, is only copied as written', () => {
    expect(items('../other/a.ts')).toEqual({ copyPath: '../other/a.ts', copyRelativePath: null, openDefault: null, reveal: null })
    expect(items('src/a.ts', { folderId: null })).toEqual({ copyPath: 'src/a.ts', copyRelativePath: null, openDefault: null, reveal: null })
  })
})

describe('other hosts', () => {
  test('WSL: opened and shown through the distro', () => {
    expect(items('src/a.ts', { folderId: 'wsl' })).toEqual({ copyPath: '/home/me/repo/src/a.ts', copyRelativePath: 'src/a.ts', openDefault: 'wsl:Ubuntu', reveal: 'wsl:Ubuntu' })
    expect(items('/tmp/x.log', { folderId: 'wsl' }).reveal).toBe('wsl:Ubuntu')
  })

  test('SSH: only the copies, since no local app or file manager reaches it', () => {
    expect(items('src/a.ts', { folderId: 'ssh' })).toEqual({ copyPath: '/srv/site/src/a.ts', copyRelativePath: 'src/a.ts', openDefault: null, reveal: null })
    expect(items('/var/log/x.log', { folderId: 'ssh' })).toEqual({ copyPath: '/var/log/x.log', copyRelativePath: null, openDefault: null, reveal: null })
  })
})

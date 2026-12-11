import { describe, expect, test } from 'bun:test'
import { chatFolderBelow, classifyLinkHref, containingFolder, fromChatFolder, looksLikeFilePath, opensInAppBrowser, toChatFolder, folderRelativePath } from '../src/lib/link-targets.ts'

describe('containingWorkspace', () => {
  const folders = [
    { id: 'main', path: '/home/me/repo' },
    { id: 'wt', path: '/home/me/repo/.worktrees/fix' },
    { id: 'win', path: 'C:\\dev\\app' }
  ]

  test('finds the checkout a full path lies in, the deepest root first', () => {
    expect(containingFolder('/home/me/repo/src/a.ts', folders)).toEqual({ folderId: 'main', path: 'src/a.ts' })
    expect(containingFolder('/home/me/repo/.worktrees/fix/src/a.ts', folders)).toEqual({ folderId: 'wt', path: 'src/a.ts' })
    expect(containingFolder('c:/DEV/app/README.md', folders)).toEqual({ folderId: 'win', path: 'README.md' })
  })

  test('nothing for a path in no workspace, or a relative one', () => {
    expect(containingFolder('/etc/hosts', folders)).toBeNull()
    expect(containingFolder('/home/me/repository/a.ts', folders)).toBeNull()
    expect(containingFolder('src/a.ts', folders)).toBeNull()
  })
})

describe('opensInAppBrowser', () => {
  test('a plain click opens the default browser, Mod+click an in-app tab', () => {
    expect(opensInAppBrowser({ modifier: false, shift: false })).toBe(false)
    expect(opensInAppBrowser({ modifier: true, shift: false })).toBe(true)
  })

  test('Shift+click always opens the default browser (issue #41)', () => {
    expect(opensInAppBrowser({ modifier: false, shift: true })).toBe(false)
    expect(opensInAppBrowser({ modifier: true, shift: true })).toBe(false)
  })
})

describe('classifyLinkHref', () => {
  test('web, system, anchor and blocked schemes', () => {
    expect(classifyLinkHref('https://example.com/a?b=1')).toEqual({ kind: 'web', url: 'https://example.com/a?b=1' })
    expect(classifyLinkHref('HTTP://x.dev')).toEqual({ kind: 'web', url: 'HTTP://x.dev' })
    expect(classifyLinkHref('//cdn.example.com/x')).toEqual({ kind: 'web', url: 'https://cdn.example.com/x' })
    expect(classifyLinkHref('mailto:a@b.c')).toEqual({ kind: 'system', url: 'mailto:a@b.c' })
    expect(classifyLinkHref('#section')).toEqual({ kind: 'anchor' })
    expect(classifyLinkHref('javascript:alert(1)')).toEqual({ kind: 'blocked' })
    expect(classifyLinkHref('data:text/html,hi')).toEqual({ kind: 'blocked' })
  })

  test('paths with line locations', () => {
    expect(classifyLinkHref('src/a.ts')).toEqual({ kind: 'file', path: 'src/a.ts' })
    expect(classifyLinkHref('src/a.ts:12')).toEqual({ kind: 'file', path: 'src/a.ts', line: 12 })
    expect(classifyLinkHref('src/a.ts:12:4')).toEqual({ kind: 'file', path: 'src/a.ts', line: 12 })
    expect(classifyLinkHref('src/a.ts#L7')).toEqual({ kind: 'file', path: 'src/a.ts', line: 7 })
    expect(classifyLinkHref('src/my%20file.md')).toEqual({ kind: 'file', path: 'src/my file.md' })
    expect(classifyLinkHref(String.raw`C:\repo\a.ts`)).toEqual({ kind: 'file', path: String.raw`C:\repo\a.ts` })
    expect(classifyLinkHref('file:///C:/repo/a.ts')).toEqual({ kind: 'file', path: 'C:/repo/a.ts' })
    expect(classifyLinkHref('file:///home/me/repo/a.ts:3')).toEqual({ kind: 'file', path: '/home/me/repo/a.ts', line: 3 })
  })
})

describe('workspaceRelativePath', () => {
  test('relative paths stay inside the workspace', () => {
    expect(folderRelativePath('./src/a.ts', '/repo')).toBe('src/a.ts')
    expect(folderRelativePath('../other/a.ts', '/repo')).toBeNull()
  })
  test('absolute paths under the root', () => {
    expect(folderRelativePath('/repo/src/a.ts', '/repo/')).toBe('src/a.ts')
    expect(folderRelativePath('/repository/a.ts', '/repo')).toBeNull()
    expect(folderRelativePath(String.raw`c:\Repo\src\a.ts`, String.raw`C:\repo`)).toBe('src/a.ts')
    expect(folderRelativePath('/etc/hosts', '/repo')).toBeNull()
  })
})

describe('looksLikeFilePath', () => {
  test('paths and file names read as paths', () => {
    for (const path of ['src/a.ts', 'src/a.ts:12', './run.sh', String.raw`C:\Users\me\diagram.png`, '/tmp/out/flow.svg', 'diagram.png', 'README.md', '~/notes.md']) {
      expect(looksLikeFilePath(path)).toBe(true)
    }
  })

  test('full paths, to folders, with spaces or in other scripts', () => {
    for (const path of [
      String.raw`C:\dev\acp-harness`,
      String.raw`C:\Program Files (x86)\App\readme.txt`,
      String.raw`G:\マイドライブ\Obsidian\メモ.md`,
      String.raw`\\wsl.localhost\Ubuntu\home\me\a.ts`,
      '/home/me/project',
      '/tmp/out/flow.svg:3'
    ]) {
      expect(looksLikeFilePath(path)).toBe(true)
    }
  })

  test('code, commands and links do not', () => {
    for (const text of ['console.log', 'a.b', 'npm run build', 'https://example.com/a.png', 'foo()', 'v1.2', '', 'x // y.ts', '/compact', 'and/or', '@types/node', '//cdn.example.com/a.js', 'C:\\', 'C:\\x  y\\z', 'cd C:\\dev']) {
      expect(looksLikeFilePath(text)).toBe(false)
    }
  })
})

describe('a chat whose folder is a subfolder of its workspace', () => {
  test('its folder below the root', () => {
    expect(chatFolderBelow(String.raw`C:\repo\packages\app`, String.raw`c:\Repo`)).toBe('packages/app')
    expect(chatFolderBelow('/repo', '/repo')).toBeNull()
    expect(chatFolderBelow('/elsewhere', '/repo')).toBeNull()
  })
  test('relative paths it writes start from its folder', () => {
    expect(fromChatFolder('src/a.ts', 'packages/app')).toBe('packages/app/src/a.ts')
    expect(fromChatFolder('./a.ts', 'packages/app')).toBe('packages/app/a.ts')
    expect(fromChatFolder('../../README.md', 'packages/app')).toBe('README.md')
    expect(fromChatFolder('../../../x', 'packages/app')).toBe('../x')
    expect(fromChatFolder('/abs/a.ts', 'packages/app')).toBe('/abs/a.ts')
    expect(fromChatFolder('src/a.ts', null)).toBe('src/a.ts')
  })
  test('files picked from the @ menu are written as it reads them', () => {
    expect(toChatFolder('packages/app/src/a.ts', 'packages/app')).toBe('src/a.ts')
    expect(toChatFolder('Packages/App/a.ts', 'packages/app')).toBe('a.ts')
    expect(toChatFolder('packages/lib/b.ts', 'packages/app')).toBe('../lib/b.ts')
    expect(toChatFolder('README.md', 'packages/app')).toBe('../../README.md')
    expect(toChatFolder('README.md', null)).toBe('README.md')
    // Round trip.
    expect(fromChatFolder(toChatFolder('packages/lib/b.ts', 'packages/app'), 'packages/app')).toBe('packages/lib/b.ts')
  })
})

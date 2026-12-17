import { describe, expect, test } from 'bun:test'
import { isFeedbackShortcut } from '../src/features/feedback/model/shortcut.ts'
import { repoRelativePath, withRepoPaths } from '../src/features/feedback/model/source-paths.ts'
import { sameView } from '../src/features/feedback/model/views.ts'
import type { FeedbackPayload } from '@zomfy/protocol'

// docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md: the tool's pure parts. The
// bundle on disk is the daemon's (packages/daemon/src/contexts/feedback/bundles.test.ts).

const repo = 'C:\\repo'
const vite = 'C:\\repo\\apps\\desktop'

describe('feedback tool', () => {
  test('source paths become relative to the repository', () => {
    expect(repoRelativePath('http://localhost:1433/src/App.tsx?t=123', vite, repo)).toBe('apps/desktop/src/App.tsx')
    expect(repoRelativePath('/src/App.tsx', vite, repo)).toBe('apps/desktop/src/App.tsx')
    expect(repoRelativePath('/@fs/C:/repo/packages/protocol/src/index.ts', vite, repo)).toBe('packages/protocol/src/index.ts')
    expect(repoRelativePath('file:///C:/repo/apps/desktop/src/x.tsx', vite, repo)).toBe('apps/desktop/src/x.tsx')
    expect(repoRelativePath('C:\\elsewhere\\y.ts', vite, repo)).toBe('C:/elsewhere/y.ts')
  })

  test('Ctrl+Shift+. (or Cmd+Shift+.) is the toggle, by key position', () => {
    const key = { code: 'Period', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false }
    expect(isFeedbackShortcut(key)).toBe(true)
    expect(isFeedbackShortcut({ ...key, ctrlKey: false, metaKey: true })).toBe(true)
    expect(isFeedbackShortcut({ ...key, shiftKey: false })).toBe(false)
    expect(isFeedbackShortcut({ ...key, altKey: true })).toBe(false)
    expect(isFeedbackShortcut({ ...key, code: 'Comma' })).toBe(false)
  })

  test('one view: same URL, same open layers and most of the grid showing the same elements', () => {
    const print = { url: 'http://localhost/', cells: Array.from({ length: 48 }, (_, i) => i + 1), layers: [] as number[] }
    const someMoved = { ...print, cells: print.cells.map((cell, i) => (i < 10 ? 0 : cell)) }
    const mostMoved = { ...print, cells: print.cells.map((cell, i) => (i < 20 ? 0 : cell)) }
    expect(sameView(print, someMoved)).toBe(true)
    expect(sameView(print, mostMoved)).toBe(false)
    expect(sameView(print, { ...print, layers: [7] })).toBe(false)
    expect(sameView(print, { ...print, url: 'http://localhost/?window=dashboard' })).toBe(false)
  })

  test('a dev build writes every source of a pin relative to the repository', () => {
    const payload: FeedbackPayload = {
      context: { at: '', url: '', title: '', theme: 'dark', viewport: { width: 1, height: 1, dpr: 1 }, windowRole: 'main', selectedTabs: [], focused: null, build: 'dev' },
      pins: [
        {
          n: 1, kind: 'element', comment: '', selector: null, component: 'ThreadRow', tag: 'div', text: '', box: { x: 0, y: 0, width: 1, height: 1 }, styles: '', view: 1, onOverview: false, crop: false,
          source: { file: 'http://localhost:1433/src/components/ThreadRow.tsx?t=1', line: 42, column: 7 },
          stack: [{ name: 'Sidebar', source: { file: '/src/components/Sidebar.tsx', line: 10, column: null } }],
        },
      ],
      drawings: [],
      views: [],
      overview: true,
    }
    const fixed = withRepoPaths(payload, vite, repo)
    expect(fixed.pins[0]!.source!.file).toBe('apps/desktop/src/components/ThreadRow.tsx')
    expect(fixed.pins[0]!.stack[0]!.source!.file).toBe('apps/desktop/src/components/Sidebar.tsx')
  })
})

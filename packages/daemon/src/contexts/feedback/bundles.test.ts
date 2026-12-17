import { describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FeedbackPayload } from '@zomfy/protocol'
import { buildFeedbackMarkdown, buildFeedbackSummary, bundleFolderName, bundleSummary, createBundle, saveBundle, saveBundleImage } from './bundles.ts'

// docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md: a bundle on disk.

const payload: FeedbackPayload = {
  context: {
    at: '2026-11-27T09:30:12.345Z',
    url: 'http://localhost:1433/',
    title: 'Zomfy',
    theme: 'dark',
    viewport: { width: 1280, height: 800, dpr: 1 },
    windowRole: 'main',
    selectedTabs: ['Fix the sidebar'],
    focused: null,
    build: 'dev',
  },
  pins: [
    {
      n: 1,
      kind: 'element',
      comment: 'Too low',
      selector: '[data-thread-row]',
      component: 'ThreadRow',
      source: { file: 'apps/desktop/src/components/ThreadRow.tsx', line: 42, column: 7 },
      stack: [{ name: 'Sidebar', source: { file: 'apps/desktop/src/components/Sidebar.tsx', line: 10, column: null } }],
      tag: 'div',
      text: '  Fix   the sidebar ',
      box: { x: 10.4, y: 20, width: 200, height: 28 },
      styles: 'color: red;',
      view: 1,
      onOverview: false,
      crop: true,
    },
  ],
  drawings: [
    { n: 2, kind: 'arrow', comment: 'Move it here', points: [[100, 100], [300, 120]], view: 1, onOverview: false },
    { n: 3, kind: 'rect', comment: 'Settings row', points: [[10, 10], [50, 30]], view: 2, onOverview: true },
  ],
  views: [
    { n: 1, marks: [1, 2] },
    { n: 2, marks: [3] },
  ],
  overview: true,
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`

describe('feedback bundles', () => {
  test('a bundle folder name sorts by time and has no colons', () => {
    expect(bundleFolderName(new Date('2026-11-27T09:30:12.345Z'))).toBe('2026-11-27T09-30-12-345Z')
  })

  test('the Markdown lists marks in number order with component, source and comment', () => {
    const markdown = buildFeedbackMarkdown(payload, 'C:\\tmp\\fb')
    expect(markdown).toContain('Folder: `C:/tmp/fb`')
    expect(markdown).toContain('- `screenshot-1.png`: the screen when marks 1, 2 were made, with them drawn')
    expect(markdown).toContain('- `screenshot-2.png`: the screen when mark 3 was made, with it drawn')
    expect(markdown).toContain('- `screenshot.png`: the screen at send time, with mark 3 (those still on it)')
    expect(markdown).toContain('- Shot: `screenshot-1.png`\n- Crop: `element-1.png`')
    expect(markdown).toContain('- Shot: `screenshot-2.png`, also on `screenshot.png`')
    expect(markdown).toContain('Selected tabs: "Fix the sidebar"')
    expect(markdown).toContain('Window: main, theme dark, dev build')
    expect(markdown).toContain('## 1. Element: Too low')
    expect(markdown).toContain('`ThreadRow` at `apps/desktop/src/components/ThreadRow.tsx:42:7`')
    expect(markdown).toContain('Text: "Fix the sidebar"')
    expect(markdown).toContain('## 2. Drawing: Move it here')
    expect(markdown).toContain('arrow from (100, 100) to (300, 120)')
    expect(markdown.indexOf('## 1.')).toBeLessThan(markdown.indexOf('## 2.'))
  })

  test('a production build has no component or source, and the Markdown leaves that line out', () => {
    const production: FeedbackPayload = {
      ...payload,
      context: { ...payload.context, build: 'production' },
      pins: payload.pins.map((pin) => ({ ...pin, component: null, source: null, stack: [] })),
    }
    const markdown = buildFeedbackMarkdown(production, '/tmp/fb')
    expect(markdown).not.toContain('Component:')
    expect(markdown).toContain('Selector: `[data-thread-row]`')
    expect(markdown).toContain('production build')
    expect(buildFeedbackSummary(production, '/tmp/fb')).toContain('1. `<div>` [screenshot-1.png]: Too low')
  })

  test('marks whose shots could not be taken are written without them, and no missing image is named', () => {
    const bare: FeedbackPayload = {
      ...payload,
      pins: payload.pins.map((pin) => ({ ...pin, view: null, crop: false })),
      drawings: payload.drawings.map((drawing) => ({ ...drawing, view: null, onOverview: false })),
      views: [],
      overview: false,
    }
    const markdown = buildFeedbackMarkdown(bare, '/tmp/fb')
    expect(markdown).not.toContain('screenshot.png')
    expect(markdown).not.toContain('screenshot-1.png')
    expect(markdown).toContain('## 1. Element: Too low\n\n- Shot: (none)')
  })

  test('the summary has the folder and one line per mark', () => {
    const summary = buildFeedbackSummary(payload, '/tmp/fb')
    expect(summary.split('\n')).toEqual([
      'UI feedback: `/tmp/fb` (read `feedback.md` and look at the screenshots it names)',
      '1. `ThreadRow` `apps/desktop/src/components/ThreadRow.tsx:42:7` [screenshot-1.png]: Too low',
      '2. arrow from (100, 100) to (300, 120) [screenshot-1.png]: Move it here',
      '3. rectangle at (10, 10), 40×20 [screenshot-2.png]: Settings row',
    ])
  })

  test('a bundle is made, its images written one by one, then feedback.json and feedback.md', async () => {
    const base = await mkdtemp(join(tmpdir(), 'zomfy-feedback-test-'))
    try {
      const at = new Date('2026-11-27T09:30:12.345Z')
      const bundle = await createBundle(base, at)
      expect(bundle).toEqual({ id: '2026-11-27T09-30-12-345Z', dir: join(base, '2026-11-27T09-30-12-345Z') })
      // Two in the same millisecond get their own folders.
      expect((await createBundle(base, at)).id).toBe('2026-11-27T09-30-12-345Z-1')
      await saveBundleImage(base, bundle.id, { kind: 'overview' }, dataUrl)
      await saveBundleImage(base, bundle.id, { kind: 'view', n: 1 }, dataUrl)
      await saveBundleImage(base, bundle.id, { kind: 'view', n: 2 }, dataUrl)
      await saveBundleImage(base, bundle.id, { kind: 'crop', n: 1 }, dataUrl)
      const saved = await saveBundle(base, bundle.id, payload)
      expect(saved.dir).toBe(bundle.dir)
      for (const name of ['screenshot.png', 'screenshot-1.png', 'screenshot-2.png', 'element-1.png']) expect(await readFile(join(bundle.dir, name))).toEqual(PNG)
      const json = JSON.parse(await readFile(join(bundle.dir, 'feedback.json'), 'utf8'))
      expect(json.pins[0].source.file).toBe('apps/desktop/src/components/ThreadRow.tsx')
      expect(json.screenshot).toBe('screenshot.png')
      expect(await readFile(join(bundle.dir, 'feedback.md'), 'utf8')).toContain('## 1. Element: Too low')
      expect(saved.summary).toContain('Too low')
      expect(await bundleSummary(base, bundle.id)).toBe(saved.summary)
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  })

  test('an image that is not a PNG data URL, a bad number or an id the daemon did not make is refused', async () => {
    const base = await mkdtemp(join(tmpdir(), 'zomfy-feedback-test-'))
    try {
      const { id } = await createBundle(base)
      await expect(saveBundleImage(base, id, { kind: 'overview' }, 'nope')).rejects.toThrow('PNG')
      await expect(saveBundleImage(base, id, { kind: 'crop', n: 0 }, dataUrl)).rejects.toThrow('positive integer')
      await expect(saveBundleImage(base, '../escape', { kind: 'overview' }, dataUrl)).rejects.toThrow('No feedback bundle')
      await expect(saveBundle(base, '..', payload)).rejects.toThrow('No feedback bundle')
    } finally {
      await rm(base, { recursive: true, force: true })
    }
  })
})

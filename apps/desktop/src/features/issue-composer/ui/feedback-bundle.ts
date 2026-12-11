import { getVersion } from '@tauri-apps/api/app'
import { isTauri } from '@tauri-apps/api/core'
import type { FeedbackBox, FeedbackDrawing, FeedbackPayload, FeedbackPin, FeedbackPoint, GithubIssueEnvironmentLine } from '@zomfy/protocol'
import {
  createFeedbackBundle,
  describePin,
  feedbackMarkArea,
  saveFeedbackImage,
  saveFeedbackPayload,
  type DrawingMark,
  type ElementMark,
  type FeedbackMark,
  type FeedbackViewShot,
  withRepoPaths
} from '@/features/feedback'
import { WINDOW_ROLE } from '@/lib/window-role'
import { daemonGithub } from '../api/github'
import type { IssueBundle } from '../model/bundle'
import { CROP_MARGIN, focusInCrop } from '../model/crop-focus'

// The issue composer's bundle, made from the feedback tool's marks (docs/specs/feedback-to-issues.md):
// each mark's crop (a pin's own, a drawing's cut from its view's shot), its view, and the environment.
// The bundle is also written to disk through the daemon, as Send does, so it outlives the composer.

const DEV_BUILD = import.meta.env.DEV

/** `box` (CSS px of the view) and a margin, cut from a view's shot taken at the capped device pixel ratio. */
export async function cropFromShot(shot: string, box: FeedbackBox, margin = CROP_MARGIN): Promise<string | null> {
  const image = new Image()
  image.src = shot
  await image.decode()
  const scale = Math.min(devicePixelRatio, 2)
  const x = Math.max(0, Math.floor((box.x - margin) * scale))
  const y = Math.max(0, Math.floor((box.y - margin) * scale))
  const width = Math.min(image.naturalWidth - x, Math.ceil((box.width + 2 * margin) * scale))
  const height = Math.min(image.naturalHeight - y, Math.ceil((box.height + 2 * margin) * scale))
  if (width <= 0 || height <= 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.drawImage(image, x, y, width, height, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

/** Where a mark's number sits: an element's top-left corner, a drawing's start (a rectangle's top-left). */
function numberAt(mark: FeedbackMark): FeedbackPoint {
  if (mark.kind === 'element') return [mark.box.x, mark.box.y]
  const first = mark.points[0]!
  const last = mark.points[mark.points.length - 1]!
  return mark.kind === 'rect' ? [Math.min(first[0], last[0]), Math.min(first[1], last[1])] : first
}

/** The layers open over the page now (a dialog, a menu), by their name. */
function openLayers(): string[] {
  const layers = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')]
  return layers
    .filter((layer) => !layer.closest('#zomfy-feedback'))
    .map((layer) => {
      const label = layer.getAttribute('aria-label') ?? (layer.getAttribute('aria-labelledby') ? document.getElementById(layer.getAttribute('aria-labelledby')!)?.textContent : null)
      return `${layer.getAttribute('role')}${label ? ` "${label.replace(/\s+/g, ' ').trim()}"` : ''}`
    })
}

async function appVersion(): Promise<string> {
  if (!isTauri()) return DEV_BUILD ? 'dev server' : 'browser'
  return `${await getVersion().catch(() => 'unknown')}${DEV_BUILD ? ' (dev build)' : ''}`
}

export async function environmentLines(pins: FeedbackPin[]): Promise<GithubIssueEnvironmentLine[]> {
  const layers = openLayers()
  const system = await daemonGithub.system().catch(() => null)
  const lines: GithubIssueEnvironmentLine[] = [
    { label: 'Zomfy', value: await appVersion() },
    ...(system ? [{ label: 'OS', value: system.os }, { label: 'Host', value: system.host }] : []),
    { label: 'Window', value: `${WINDOW_ROLE}, ${innerWidth}×${innerHeight} at ${devicePixelRatio}×` },
    { label: 'Theme', value: document.documentElement.classList.contains('dark') ? 'dark' : 'light' },
    { label: 'Page', value: `${location.pathname}${location.hash}` }
  ]
  if (layers.length) lines.push({ label: 'Open layer', value: layers.join(', ') })
  for (const pin of pins) {
    if (!pin.component && !pin.source) continue
    const source = pin.source ? [pin.source.file, pin.source.line].filter((part) => part !== null).join(':') : null
    lines.push({ label: `Pin ${pin.n}`, value: [pin.component, source].filter(Boolean).join(' ') })
  }
  return lines
}

/** A local `yyyy-mm-dd`, the day in the images' path. */
function today(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Builds the composer's bundle from the marks and saves it to disk; the bundle id is the one in the image paths. */
export async function saveIssueBundle(marks: FeedbackMark[], views: FeedbackViewShot[]): Promise<IssueBundle> {
  const shotOf = new Map(views.map((view) => [view.n, view.shot]))
  const viewSize = { width: innerWidth, height: innerHeight }
  const used = views.filter((view) => view.shot && marks.some((mark) => mark.view === view.n))
  const number = new Map(used.map((view, index) => [view.n, index + 1]))
  const elements = marks.filter((mark): mark is ElementMark => mark.kind === 'element')
  const crops = new Map<number, string | null>()
  for (const mark of marks) {
    if (mark.kind === 'element') crops.set(mark.n, mark.crop ?? null)
    else {
      const shot = shotOf.get(mark.view)
      crops.set(mark.n, shot ? await cropFromShot(shot, feedbackMarkArea(mark)).catch(() => null) : null)
    }
  }
  const pins = await Promise.all(elements.map((mark) => describePin(mark, { view: number.get(mark.view) ?? null, onOverview: false, crop: !!crops.get(mark.n) })))
  const drawings: FeedbackDrawing[] = marks
    .filter((mark): mark is DrawingMark => mark.kind !== 'element')
    .map((mark) => ({
      n: mark.n,
      kind: mark.kind,
      comment: mark.comment.trim(),
      points: mark.points.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]),
      view: number.get(mark.view) ?? null,
      onOverview: false
    }))
  let payload: FeedbackPayload = {
    context: {
      at: new Date().toISOString(),
      url: location.href,
      title: document.title,
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      windowRole: WINDOW_ROLE,
      selectedTabs: [],
      focused: null,
      build: DEV_BUILD ? 'dev' : 'production'
    },
    pins,
    drawings,
    views: used.map((view) => ({ n: number.get(view.n)!, marks: marks.filter((mark) => mark.view === view.n).map((mark) => mark.n) }))
  }
  // A dev build names sources as the browser sees them; the issue names them from the repository's root.
  const viteRoot = import.meta.env.VITE_ZOMFY_VITE_ROOT
  const repoRoot = import.meta.env.VITE_ZOMFY_REPO_ROOT
  if (viteRoot && repoRoot) payload = withRepoPaths(payload, viteRoot, repoRoot)
  const bundle = await createFeedbackBundle()
  for (const view of used) await saveFeedbackImage(bundle.id, { kind: 'view', n: number.get(view.n)! }, view.shot!)
  for (const [n, crop] of crops) if (crop) await saveFeedbackImage(bundle.id, { kind: 'crop', n }, crop)
  await saveFeedbackPayload(bundle.id, payload)
  return {
    id: bundle.id,
    date: today(),
    marks: marks.map((mark) => ({
      number: mark.n,
      comment: mark.comment,
      crop: crops.get(mark.n) ?? null,
      view: shotOf.get(mark.view) ?? null,
      focus: focusInCrop(feedbackMarkArea(mark), numberAt(mark), viewSize)
    })),
    environment: await environmentLines(payload.pins)
  }
}

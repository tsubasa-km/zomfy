import type { FeedbackBundleRef, FeedbackDelivery, FeedbackDrawing, FeedbackPayload } from '@zomfy/protocol'
import { createFeedbackBundle, saveFeedbackImage, saveFeedbackPayload, sendFeedbackSummary } from '../api/feedback-api'
import { getFeedbackState, type DrawingMark, type ElementMark, type FeedbackShot } from '../model/feedback-store'
import { describePin } from '../model/pins'
import { withRepoPaths } from '../model/source-paths'
import { onScreen } from '../model/views'
import { pageContext } from './page'

// Send (docs/specs/dev-feedback-overlay.md, "Send"): the bundle goes to this window's daemon, which
// writes it to disk and sends its summary to the chat that asked.

/**
 * Saves the current marks as a bundle: `overview` is the screen now (null when it could not be taken),
 * `currentView` the view on it.
 * Views are numbered in the order they were first marked, skipping views whose marks are gone.
 */
export async function saveCurrentBundle(host: HTMLElement, overview: FeedbackShot | null, currentView: number | null): Promise<FeedbackBundleRef & { summary: string }> {
  const { marks, views } = getFeedbackState()
  const used = views.filter((view) => view.shot && marks.some((mark) => mark.view === view.n))
  const number = new Map(used.map((view, index) => [view.n, index + 1]))
  const elementMarks = marks.filter((mark): mark is ElementMark => mark.kind === 'element')
  const pins = await Promise.all(
    elementMarks.map((mark) => describePin(mark, { view: number.get(mark.view) ?? null, onOverview: !!overview && onScreen(mark.element, host), crop: !!mark.crop })),
  )
  const drawings: FeedbackDrawing[] = marks
    .filter((mark): mark is DrawingMark => mark.kind !== 'element')
    .map((mark) => ({
      n: mark.n,
      kind: mark.kind,
      comment: mark.comment.trim(),
      points: mark.points.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]),
      view: number.get(mark.view) ?? null,
      onOverview: !!overview && mark.view === currentView,
    }))
  let payload: FeedbackPayload = {
    context: pageContext(host),
    pins,
    drawings,
    views: used.map((view) => ({ n: number.get(view.n)!, marks: marks.filter((mark) => mark.view === view.n).map((mark) => mark.n) })),
    overview: !!overview,
  }
  // The dev server says where it serves from, so sources are written relative to the repository.
  const viteRoot = import.meta.env.VITE_ZOMFY_VITE_ROOT
  const repoRoot = import.meta.env.VITE_ZOMFY_REPO_ROOT
  if (viteRoot && repoRoot) payload = withRepoPaths(payload, viteRoot, repoRoot)

  const bundle = await createFeedbackBundle()
  if (overview) await saveFeedbackImage(bundle.id, { kind: 'overview' }, overview.png)
  for (const view of used) await saveFeedbackImage(bundle.id, { kind: 'view', n: number.get(view.n)! }, view.shot!.png)
  for (const mark of elementMarks) if (mark.crop) await saveFeedbackImage(bundle.id, { kind: 'crop', n: mark.n }, mark.crop)
  return saveFeedbackPayload(bundle.id, payload)
}

/** Sends a saved bundle's summary into the chat that started this dev server, or the preview's. */
export function sendBundleSummary(id: string): Promise<FeedbackDelivery> {
  return sendFeedbackSummary(id, import.meta.env.VITE_ZOMFY_FEEDBACK_REPORT_TO)
}

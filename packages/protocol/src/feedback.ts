// The feedback tool's bundle (docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md):
// the marks the person made over the app, each with its comment, and the page's state. The window
// sends it to its daemon, which writes it to disk and can send its summary to a chat.

export type FeedbackPoint = [number, number]

export interface FeedbackBox {
  x: number
  y: number
  width: number
  height: number
}

export interface FeedbackSource {
  file: string
  line: number | null
  column: number | null
}

export interface FeedbackFrame {
  name: string | null
  source: FeedbackSource | null
}

export interface FeedbackPin {
  n: number
  kind: 'element'
  comment: string
  selector: string | null
  /** The React component that rendered it; null in a production build, which cannot know it. */
  component: string | null
  /** Its source `file:line`, relative to the repository; null in a production build. */
  source: FeedbackSource | null
  /** The owner stack, innermost first; empty in a production build. */
  stack: FeedbackFrame[]
  tag: string
  text: string
  box: FeedbackBox
  styles: string
  /** The view whose shot shows this mark (`screenshot-<view>.png`), or null when none was taken. */
  view: number | null
  /** Whether the mark is drawn on the overview, `screenshot.png`: its element was still on screen. */
  onOverview: boolean
  /** Whether `element-<n>.png`, a crop around the element as it was when pinned, was saved. */
  crop: boolean
}

export interface FeedbackDrawing {
  n: number
  kind: 'stroke' | 'arrow' | 'rect'
  comment: string
  /** A stroke's points; an arrow's start and end; a rectangle's two opposite corners. */
  points: FeedbackPoint[]
  view: number | null
  /** Drawn on the overview only when the screen at send time is the view it was drawn on. */
  onOverview: boolean
}

/** One screen the person marked: its shot holds every mark made while the screen looked like this. */
export interface FeedbackView {
  n: number
  marks: number[]
}

export interface FeedbackContext {
  at: string
  url: string
  title: string
  theme: 'light' | 'dark'
  viewport: { width: number; height: number; dpr: number }
  windowRole: string
  selectedTabs: string[]
  focused: string | null
  /** A dev build knows each pin's component and source; a production build does not. */
  build: 'dev' | 'production'
}

export interface FeedbackPayload {
  context: FeedbackContext
  pins: FeedbackPin[]
  drawings: FeedbackDrawing[]
  views: FeedbackView[]
  /** Whether `screenshot.png`, the screen at send time, was saved; its capture may have failed or taken too long. */
  overview: boolean
}

/**
 * An image of a bundle: `screenshot.png` (the overview at send time), `screenshot-<n>.png` (a view's
 * shot) or `element-<n>.png` (a pin's crop).
 */
export type FeedbackImage = { kind: 'overview' } | { kind: 'view'; n: number } | { kind: 'crop'; n: number }

/** Where a bundle's summary went: into a chat, waiting for the chat to finish its turn, or left to the window to copy. */
export type FeedbackDelivery =
  | { kind: 'sent'; title: string }
  | { kind: 'queued'; title: string }
  | { kind: 'clipboard'; reason: string }

export interface FeedbackBundleRef {
  /** The bundle's folder name, sortable by time: `2026-11-27T09-30-12-345Z`. */
  id: string
  /** Its folder on the daemon's host. */
  dir: string
}

export const FEEDBACK_METHODS = {
  feedbackCreate: '_harness/feedback/create',
  feedbackSaveImage: '_harness/feedback/saveImage',
  feedbackSave: '_harness/feedback/save',
  feedbackSend: '_harness/feedback/send'
} as const

export interface FeedbackRequests {
  /** Makes an empty bundle folder; its images and payload follow, one request each. */
  [FEEDBACK_METHODS.feedbackCreate]: { params: Record<string, never>; result: FeedbackBundleRef }
  /** Writes one image of a bundle; `png` is a `data:image/png;base64,` URL. */
  [FEEDBACK_METHODS.feedbackSaveImage]: { params: { id: string; image: FeedbackImage; png: string }; result: { path: string } }
  /** Writes `feedback.json` and `feedback.md`; returns the short summary for a chat. */
  [FEEDBACK_METHODS.feedbackSave]: { params: { id: string; payload: FeedbackPayload }; result: FeedbackBundleRef & { summary: string } }
  /**
   * Sends a saved bundle's summary as a prompt to the chat that asked for the feedback: `reportTo`
   * (a dev build started by an agent) or the one the daemon was started for (a preview). It waits
   * while that chat is busy; with no chat, the window copies the summary.
   */
  [FEEDBACK_METHODS.feedbackSend]: { params: { id: string; reportTo?: string }; result: FeedbackDelivery }
}

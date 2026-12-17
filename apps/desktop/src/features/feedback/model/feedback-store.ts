import type { ReactGrabElementContext } from 'react-grab/primitives'
import type { FeedbackBox, FeedbackDrawing, FeedbackPoint } from '@zomfy/protocol'
import { createExternalStore } from '@/stores/external-store'
import type { ViewPrint } from './views'

// The feedback tool's marks (docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md):
// whether feedback mode is on, the pins and drawings with their comments and crops, and the views
// they were made on with each view's shot. The overlay writes them; the title bar's button and the
// issue composer read them. In memory: a window's marks last until they are sent or cleared.

export interface ElementMark {
  n: number
  kind: 'element'
  element: Element
  /** Where the element is (kept up to date while it moves), or was when it left the page. */
  box: FeedbackBox
  /** What react-grab reads of the element: selector, styles and, in a dev build, its components. */
  context: Promise<ReactGrabElementContext | null>
  /** Module paths read when pinned, while the element was still on the page (dev builds). */
  paths: Map<string, string>
  /** A PNG data URL cut from its view's shot around the element; undefined until it is taken, null when none could be. */
  crop: string | null | undefined
  view: number
  comment: string
}

export interface DrawingMark {
  n: number
  kind: FeedbackDrawing['kind']
  points: FeedbackPoint[]
  view: number
  comment: string
}

export type FeedbackMark = ElementMark | DrawingMark

export interface FeedbackShot {
  /** A PNG data URL of the viewport with the view's marks drawn. */
  png: string
  /** The viewport's width when it was taken, CSS px: with the image's own width it gives the shot's scale. */
  width: number
}

/** One screen the person marked, with the latest shot of it (taken as its latest mark was made). */
export interface FeedbackViewShot {
  n: number
  print: ViewPrint
  /** Null until taken, and for good when none could be. */
  shot: FeedbackShot | null
}

interface FeedbackState {
  active: boolean
  marks: FeedbackMark[]
  views: FeedbackViewShot[]
  /** The number the next mark gets; numbers are not reused until the marks are cleared. */
  next: number
}

const store = createExternalStore<FeedbackState>({ active: false, marks: [], views: [], next: 1 })

export const getFeedbackState = (): FeedbackState => store.get()
export const useFeedbackMode = (): boolean => store.use((s) => s.active)
export const useFeedbackMarks = (): FeedbackMark[] => store.use((s) => s.marks)
export const useFeedbackViews = (): FeedbackViewShot[] => store.use((s) => s.views)
export const subscribeFeedback = (listener: () => void): (() => void) => store.subscribe(listener)

export function setFeedbackMode(active: boolean): void {
  if (store.get().active !== active) store.update((s) => ({ ...s, active }))
}

export function toggleFeedbackMode(): void {
  store.update((s) => ({ ...s, active: !s.active }))
}

/** Adds a mark with the next number, on a view already in `views` (see addFeedbackView). */
export function addFeedbackMark<M extends FeedbackMark>(mark: Omit<M, 'n'>): M {
  const full = { ...mark, n: store.get().next } as M
  store.update((s) => ({ ...s, marks: [...s.marks, full], next: s.next + 1 }))
  return full
}

export function addFeedbackView(print: ViewPrint): FeedbackViewShot {
  const view: FeedbackViewShot = { n: store.get().views.length + 1, print, shot: null }
  store.update((s) => ({ ...s, views: [...s.views, view] }))
  return view
}

export function updateFeedbackView(n: number, change: Partial<Pick<FeedbackViewShot, 'print' | 'shot'>>): void {
  store.update((s) => ({ ...s, views: s.views.map((view) => (view.n === n ? { ...view, ...change } : view)) }))
}

export function setFeedbackComment(n: number, comment: string): void {
  store.update((s) => ({ ...s, marks: s.marks.map((mark) => (mark.n === n ? { ...mark, comment } : mark)) }))
}

export function setFeedbackCrop(n: number, crop: string | null): void {
  store.update((s) => ({ ...s, marks: s.marks.map((mark) => (mark.n === n && mark.kind === 'element' ? { ...mark, crop } : mark)) }))
}

export function removeFeedbackMark(n: number): void {
  store.update((s) => ({ ...s, marks: s.marks.filter((mark) => mark.n !== n) }))
}

/** Drops every mark and view; the numbering starts again at 1. */
export function clearFeedbackMarks(): void {
  store.update((s) => ({ ...s, marks: [], views: [], next: 1 }))
}

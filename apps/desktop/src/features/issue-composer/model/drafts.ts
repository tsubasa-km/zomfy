import type { GithubIssueCreateParams, GithubIssueStep } from '@zomfy/protocol'
import type { IssueBundle, IssueBundleMark } from './bundle'

// The composer's drafts (docs/specs/feedback-to-issues.md): each one an issue to be, with the
// comments pressed into it. Pure, so the order of Create and the retry rules are tested alone.

export type DraftStatus =
  | { kind: 'editing' }
  | { kind: 'creating' }
  | { kind: 'made'; number: number; url: string }
  | { kind: 'failed'; step: GithubIssueStep | null; error: string }

export interface Draft {
  /** Stable for React and for the draft's letter and colour, which never move to another draft. */
  key: number
  title: string
  /** The template's sections by heading. */
  sections: Record<string, string>
  /** Comment numbers, ascending. */
  comments: number[]
  status: DraftStatus
}

/** What the person changed on a comment card; applies to every draft it is in. */
export interface CommentEdit {
  text: string
  wholeView: boolean
}

export interface ComposerState {
  drafts: Draft[]
  nextKey: number
  edits: Record<number, CommentEdit>
}

export function initialState(bundle: IssueBundle): ComposerState {
  const edits: Record<number, CommentEdit> = {}
  for (const mark of bundle.marks) edits[mark.number] = { text: mark.comment, wholeView: !mark.crop && !!mark.view }
  return { drafts: [emptyDraft(0)], nextKey: 1, edits }
}

function emptyDraft(key: number): Draft {
  return { key, title: '', sections: {}, comments: [], status: { kind: 'editing' } }
}

export function addDraft(state: ComposerState): ComposerState {
  return { ...state, drafts: [...state.drafts, emptyDraft(state.nextKey)], nextKey: state.nextKey + 1 }
}

export function removeDraft(state: ComposerState, key: number): ComposerState {
  return { ...state, drafts: state.drafts.filter((d) => d.key !== key) }
}

/** Changes a draft not yet made; a failed one keeps its error until it is created again. */
export function editDraft(state: ComposerState, key: number, change: (draft: Draft) => Partial<Draft>): ComposerState {
  return {
    ...state,
    drafts: state.drafts.map((d) => (d.key !== key || d.status.kind === 'made' || d.status.kind === 'creating' ? d : { ...d, ...change(d) }))
  }
}

export function toggleComment(state: ComposerState, key: number, comment: number): ComposerState {
  return editDraft(state, key, (d) => ({
    comments: d.comments.includes(comment) ? d.comments.filter((n) => n !== comment) : [...d.comments, comment].sort((a, b) => a - b)
  }))
}

export function editComment(state: ComposerState, comment: number, change: Partial<CommentEdit>): ComposerState {
  const current = state.edits[comment] ?? { text: '', wholeView: false }
  return { ...state, edits: { ...state.edits, [comment]: { ...current, ...change } } }
}

export function setStatus(state: ComposerState, key: number, status: DraftStatus): ComposerState {
  return { ...state, drafts: state.drafts.map((d) => (d.key === key ? { ...d, status } : d)) }
}

/** The drafts a comment is in, in draft order. */
export function draftsWith(state: ComposerState, comment: number): Draft[] {
  return state.drafts.filter((d) => d.comments.includes(comment))
}

/** A draft with comments or text but no title: GitHub needs one, so it cannot be created until it has one. */
export function needsTitle(draft: Draft): boolean {
  if (draft.status.kind === 'made' || draft.title.trim()) return false
  return draft.comments.length > 0 || Object.values(draft.sections).some((s) => s.trim())
}

/** A draft with no comment and no text cannot be created; nor one without a title, which GitHub needs. */
export function canCreate(draft: Draft): boolean {
  if (draft.status.kind === 'made' || draft.status.kind === 'creating') return false
  const text = Object.values(draft.sections).some((s) => s.trim())
  return !!draft.title.trim() && (draft.comments.length > 0 || text)
}

/** The drafts Create makes, in order: every one not made yet that can be. */
export function draftsToCreate(state: ComposerState): Draft[] {
  return state.drafts.filter(canCreate)
}

/** Whether the composer may close without keeping the bundle: every draft is made. */
export function allMade(state: ComposerState): boolean {
  return state.drafts.length > 0 && state.drafts.every((d) => d.status.kind === 'made')
}

/** The image a comment publishes: its crop, or its whole view when the card says so or it has no crop. */
export function publishedImage(mark: IssueBundleMark, edit: CommentEdit | undefined): string | null {
  if (edit?.wholeView && mark.view) return mark.view
  return mark.crop ?? mark.view
}

const DATA_URL = /^data:image\/png;base64,/

/** The request that creates the draft's issue. */
export function createParams(
  bundle: IssueBundle,
  state: ComposerState,
  draft: Draft,
  sections: string[],
  account: string
): GithubIssueCreateParams {
  const marks = new Map(bundle.marks.map((m) => [m.number, m]))
  return {
    account,
    title: draft.title.trim(),
    sections: sections.map((heading) => ({ heading, text: draft.sections[heading] ?? '' })),
    comments: draft.comments.flatMap((n) => {
      const mark = marks.get(n)
      if (!mark) return []
      const image = publishedImage(mark, state.edits[n])
      return [{ number: n, text: state.edits[n]?.text ?? mark.comment, pngBase64: image && DATA_URL.test(image) ? image.replace(DATA_URL, '') : null }]
    }),
    environment: bundle.environment,
    bundle: { id: bundle.id, date: bundle.date }
  }
}

/** A draft's letter: A, B, … Z, then AA. */
export function draftLetter(key: number): string {
  let n = key
  let letters = ''
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters
    n = Math.floor(n / 26) - 1
  } while (n >= 0)
  return letters
}

import type { GithubIssueEnvironmentLine } from '@zomfy/protocol'

// What the issue composer takes: a feedback bundle's marks with their images and the environment
// it was made in (docs/specs/feedback-to-issues.md). The feedback overlay builds one from its own
// bundle; the composer never reads the overlay's files.

export interface IssueBundleMark {
  /** The mark's number in the overlay, shared by pins and drawings. */
  number: number
  comment: string
  /** The crop around the element or the drawing, a `data:image/png;base64,` URL. */
  crop: string | null
  /** The whole view the mark was made on, the same kind of URL. */
  view: string | null
  /** Where the mark's number sits in `crop`, as fractions of its width and height; the card keeps it in sight. */
  focus?: { x: number; y: number }
}

export interface IssueBundle {
  /** The bundle's folder name, e.g. `2026-12-07T09-30-12-345Z`. */
  id: string
  /** `yyyy-mm-dd`, the day the bundle was made. */
  date: string
  marks: IssueBundleMark[]
  /** Zomfy's version, the OS, the host kind, theme, window size, page, open layer, pins' sources. */
  environment: GithubIssueEnvironmentLine[]
}

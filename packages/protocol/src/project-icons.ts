// A project's mark (docs/specs/project-icons.md): an image the daemon finds in the project's folder, or
// the person's choice, kept on the project.

/** The person's choice: an image file (relative to the project's folder, or absolute on its host), or the coloured initials. */
export type ProjectIconChoice = { kind: 'file'; path: string } | { kind: 'initials' }

export interface ProjectIconImage {
  /** Relative to the project's folder with "/" separators; a chosen file's as it was given. */
  path: string
  /** Untrusted content: shown as an image only. */
  dataUrl: string
}

export const PROJECT_ICON_METHODS = {
  /** The project's icon now; with `choice`, the one that choice would give (null: automatic). */
  projectIconGet: '_harness/projectIcon/get',
  /** The images found in the project's folder, best first. */
  projectIconCandidates: '_harness/projectIcon/candidates'
} as const

export interface ProjectIconRequests {
  [PROJECT_ICON_METHODS.projectIconGet]: {
    params: { projectId: string; choice?: ProjectIconChoice | null }
    /** null: the initials. */
    result: { icon: ProjectIconImage | null }
  }
  [PROJECT_ICON_METHODS.projectIconCandidates]: { params: { projectId: string }; result: { icons: ProjectIconImage[] } }
}

// Feedback becomes GitHub issues (docs/specs/feedback-to-issues.md): the accounts gh is signed in
// to on the window's own host, the target repository's issue template, and creating one issue with
// its images. The target is Zomfy's own repository, built into the daemon.

/** A GitHub account `gh` is signed in to on github.com. */
export interface GithubIssueAccount {
  login: string
  /** A `data:` URL (the app's CSP loads no remote image); empty when GitHub did not give one. */
  avatarUrl: string
  /** gh's active account; Zomfy never changes which one that is. */
  active: boolean
}

export interface GithubIssueAccounts {
  /** `missing`: gh is not installed on this host. */
  cli: 'ok' | 'missing'
  /** Empty when gh is installed but signed in to no github.com account. */
  accounts: GithubIssueAccount[]
}

/** The repository's issue template, read from its default branch. */
export interface GithubIssueTemplate {
  /** The front matter's `title`, put before every issue's title. */
  titlePrefix: string
  labels: string[]
  /** The `##` headings the person fills in, in order. */
  sections: string[]
}

export interface GithubIssueSection {
  heading: string
  text: string
}

/** One comment of the bundle in the issue: its number, its text and its image. */
export interface GithubIssueComment {
  number: number
  text: string
  /** The PNG, base64 without a data: prefix; null when the comment has no image. */
  pngBase64: string | null
}

export interface GithubIssueEnvironmentLine {
  label: string
  value: string
}

export interface GithubIssueCreateParams {
  /** The login to act as (GH_TOKEN from `gh auth token --user`). */
  account: string
  /** Without the template's prefix; the daemon adds it. */
  title: string
  /** The template's sections as the person wrote them; empty ones are kept as headings. */
  sections: GithubIssueSection[]
  comments: GithubIssueComment[]
  environment: GithubIssueEnvironmentLine[]
  /** The feedback bundle the images belong to: `<date>/<id>/<comment number>.png` on `issue-assets`. */
  bundle: { id: string; date: string }
}

/** The steps of creating one issue, in the order they run. */
export type GithubIssueStep = 'account' | 'target' | 'branch' | 'images' | 'issue'

export interface GithubIssueStepResult {
  step: GithubIssueStep
  ok: boolean
  /** What failed, as gh or GitHub said it. */
  error?: string
}

export interface GithubIssueCreateResult {
  /** Every step that ran; the last one failed when `issue` is absent. */
  steps: GithubIssueStepResult[]
  issue?: { number: number; url: string }
}

/** The computer whose daemon creates the issues, as a person reads it, for the Environment section. */
export interface GithubIssueSystem {
  /** e.g. `Windows 11 (10.0.26200)`, `macOS 15.1`, `Ubuntu 24.04 LTS`. */
  os: string
  /** `local`, or `wsl:<distro>` when the daemon runs in WSL. */
  host: string
}

export const GITHUB_ISSUE_METHODS = {
  githubIssueAccounts: '_harness/githubIssues/accounts',
  githubIssueTemplate: '_harness/githubIssues/template',
  githubIssueCreate: '_harness/githubIssues/create',
  githubIssueSystem: '_harness/githubIssues/system'
} as const

export interface GithubIssueRequests {
  /** `force` skips the short cache (after `gh auth login` in a terminal). */
  [GITHUB_ISSUE_METHODS.githubIssueAccounts]: { params: { force?: boolean }; result: GithubIssueAccounts }
  /** null when the repository has no template. */
  [GITHUB_ISSUE_METHODS.githubIssueTemplate]: { params: { account: string }; result: GithubIssueTemplate | null }
  /** Never throws for a GitHub failure: the result names the step that failed. */
  [GITHUB_ISSUE_METHODS.githubIssueCreate]: { params: GithubIssueCreateParams; result: GithubIssueCreateResult }
  [GITHUB_ISSUE_METHODS.githubIssueSystem]: { params: Record<string, never>; result: GithubIssueSystem }
}

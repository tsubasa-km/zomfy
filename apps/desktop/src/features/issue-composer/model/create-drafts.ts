import type { GithubIssueCreateResult } from '@zomfy/protocol'
import { draftsToCreate, setStatus, type ComposerState, type Draft } from './drafts'

// Create (docs/specs/feedback-to-issues.md): the drafts not made yet, in order, one at a time. Each
// turns into its issue or keeps its error; a made one is never sent again, so a second Create makes
// only the ones that failed (and any new ones).

export interface CreateRun {
  /** The composer's state now: edits made while the run goes on are kept. */
  read(): ComposerState
  write(change: (state: ComposerState) => ComposerState): void
  create(draft: Draft, state: ComposerState): Promise<GithubIssueCreateResult>
  /** The words for a failure that named no step. */
  notCreated: string
}

export async function createDrafts(run: CreateRun): Promise<void> {
  for (const draft of draftsToCreate(run.read())) {
    run.write((s) => setStatus(s, draft.key, { kind: 'creating' }))
    try {
      const result = await run.create(draft, run.read())
      const failed = result.steps.find((step) => !step.ok)
      run.write((s) =>
        setStatus(s, draft.key, result.issue ? { kind: 'made', ...result.issue } : { kind: 'failed', step: failed?.step ?? null, error: failed?.error ?? run.notCreated })
      )
    } catch (error) {
      run.write((s) => setStatus(s, draft.key, { kind: 'failed', step: null, error: error instanceof Error ? error.message : String(error) }))
    }
  }
}

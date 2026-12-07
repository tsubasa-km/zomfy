import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { GithubIssueAccounts, GithubIssueTemplate } from '@zomfy/protocol'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/i18n/i18n'
import { getSetting, setSetting } from '@/stores/settings-store'
import { daemonGithub, type IssueGithub } from '../api/github'
import { pickAccount } from '../model/accounts'
import type { IssueBundle } from '../model/bundle'
import {
  addDraft,
  allMade,
  createParams,
  draftsToCreate,
  draftsWith,
  editComment,
  editDraft,
  initialState,
  removeDraft,
  setStatus,
  toggleComment,
  type ComposerState
} from '../model/drafts'
import { CommentCard } from './CommentCard'
import { CreateBar } from './CreateBar'
import { DraftCard } from './DraftCard'

/**
 * The issue composer (docs/specs/feedback-to-issues.md): the bundle's comments on the left, the
 * drafts on the right, Create beside the account menu. `onClose` says whether every draft was made,
 * so the bundle can go; otherwise it stays on disk.
 */
export function IssueComposer({
  bundle,
  onClose,
  onCommentChange,
  github = daemonGithub
}: {
  bundle: IssueBundle
  onClose: (allMade: boolean) => void
  /** A comment edited on its card, for the mark it came from. */
  onCommentChange?: (comment: number, text: string) => void
  github?: IssueGithub
}) {
  const [state, setState] = useState<ComposerState>(() => initialState(bundle))
  const stateRef = useRef(state)
  const update = useCallback((change: (s: ComposerState) => ComposerState) => {
    stateRef.current = change(stateRef.current)
    setState(stateRef.current)
  }, [])
  const [accounts, setAccounts] = useState<GithubIssueAccounts | null>(null)
  const [account, setAccount] = useState<string | null>(null)
  const [template, setTemplate] = useState<GithubIssueTemplate | null>(null)
  const [creating, setCreating] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)

  const loadAccounts = useCallback(
    async (force: boolean) => {
      const loaded = await github.accounts(force).catch((): GithubIssueAccounts => ({ cli: 'ok', accounts: [] }))
      setAccounts(loaded)
      setAccount((current) => (current && loaded.accounts.some((a) => a.login === current) ? current : pickAccount(loaded, getSetting('issueAccount'))))
    },
    [github]
  )

  useEffect(() => {
    void loadAccounts(false)
    // Back from the terminal tab where `gh auth login` ran: ask gh again.
    const onFocus = () => void loadAccounts(true)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadAccounts])

  useEffect(() => {
    if (!account) return
    let live = true
    github.template(account).then(
      (loaded) => live && setTemplate(loaded),
      () => live && setTemplate(null)
    )
    return () => {
      live = false
    }
  }, [account, github])

  const sections = template?.sections ?? []

  const signIn = () => {
    setSignInError(null)
    github.signIn().catch((error: unknown) => setSignInError(error instanceof Error ? error.message : String(error)))
  }

  const create = async () => {
    if (!account || creating) return
    setCreating(true)
    setSetting('issueAccount', account)
    for (const draft of draftsToCreate(stateRef.current)) {
      update((s) => setStatus(s, draft.key, { kind: 'creating' }))
      const params = createParams(bundle, stateRef.current, draft, sections, account)
      try {
        const result = await github.create(params)
        const failed = result.steps.find((step) => !step.ok)
        update((s) =>
          setStatus(
            s,
            draft.key,
            result.issue ? { kind: 'made', ...result.issue } : { kind: 'failed', step: failed?.step ?? null, error: failed?.error ?? t('The issue was not created') }
          )
        )
      } catch (error) {
        update((s) => setStatus(s, draft.key, { kind: 'failed', step: null, error: error instanceof Error ? error.message : String(error) }))
      }
    }
    setCreating(false)
  }

  const live = state.drafts.filter((d) => d.status.kind !== 'made')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose(allMade(stateRef.current))}>
      <DialogContent className="flex h-[min(90vh,980px)] w-[min(96vw,1400px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
        <DialogTitle className="sr-only">{t('Issues')}</DialogTitle>
        <div className="flex min-h-0 flex-1">
          <aside className="scrollbar-sleek w-[300px] shrink-0 space-y-3 overflow-y-auto border-r border-border p-3">
            {bundle.marks.map((mark) => (
              <CommentCard
                key={mark.number}
                mark={mark}
                edit={state.edits[mark.number] ?? { text: mark.comment, wholeView: false }}
                drafts={draftsWith(state, mark.number)}
                onEdit={(change) => {
                  update((s) => editComment(s, mark.number, change))
                  if (change.text !== undefined) onCommentChange?.(mark.number, change.text)
                }}
              />
            ))}
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="scrollbar-sleek min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pt-12 pb-4">
              {state.drafts.map((draft) => (
                <DraftCard
                  key={draft.key}
                  draft={draft}
                  marks={bundle.marks}
                  edits={state.edits}
                  sections={sections}
                  titlePrefix={template?.titlePrefix ?? ''}
                  environment={bundle.environment}
                  removable={live.length > 1}
                  onChange={(change) => update((s) => editDraft(s, draft.key, () => change))}
                  onToggle={(comment) => update((s) => toggleComment(s, draft.key, comment))}
                  onRemove={() => update((s) => removeDraft(s, draft.key))}
                />
              ))}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('Add issue')}
                    disabled={creating}
                    onClick={() => update(addDraft)}
                    className="flex h-12 w-full items-center justify-center rounded-lg border border-dashed border-border text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
                  >
                    <Plus className="size-5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t('Add issue')}</TooltipContent>
              </Tooltip>
            </div>
            <div className="border-t border-border px-4 py-3">
              <CreateBar
                accounts={accounts}
                account={account}
                count={draftsToCreate(state).length}
                creating={creating}
                error={signInError}
                onPick={setAccount}
                onSignIn={signIn}
                onCreate={() => void create()}
              />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

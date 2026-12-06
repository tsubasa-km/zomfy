import { useCallback, useEffect, useRef, useState } from 'react'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { DropdownActionKind, PrimaryActionKind, RemoteOpKind } from './source-control-actions'
import { t } from '@/i18n/i18n'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const OP_FAILURE: Record<RemoteOpKind, string> = {
  push: t('Push failed'),
  force_push: t('Force push failed'),
  pull: t('Pull failed'),
  fast_forward: t('Fast-forward failed'),
  sync: t('Sync failed'),
  fetch: t('Fetch failed'),
  publish: t('Publish failed')
}

/**
 * Everything that writes to the branch: commit (plain, amend, then push or sync), the remote
 * operations, and AI message generation. One operation at a time, like Orca's commit area.
 */
export function useCommitFlows({
  workspaceId,
  repo,
  message,
  setMessage,
  stagedCount,
  stageAll,
  onSettled
}: {
  workspaceId: string
  /** A repository below the workspace; '' for its own. */
  repo: string
  message: string
  setMessage: (message: string) => void
  stagedCount: number
  stageAll: () => Promise<void>
  onSettled: () => void
}) {
  const [isCommitting, setIsCommitting] = useState(false)
  const [remoteOp, setRemoteOp] = useState<RemoteOpKind | null>(null)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [remoteError, setRemoteError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const generationSeq = useRef(0)

  const runRemote = useCallback(
    async (op: RemoteOpKind): Promise<boolean> => {
      setRemoteOp(op)
      setRemoteError(null)
      try {
        if (op === 'push' || op === 'publish') await harnessRequest(HARNESS_METHODS.gitPush, { folderId: workspaceId, repo })
        else if (op === 'force_push') await harnessRequest(HARNESS_METHODS.gitPush, { folderId: workspaceId, repo, forceWithLease: true })
        else if (op === 'pull') await harnessRequest(HARNESS_METHODS.gitPull, { folderId: workspaceId, repo })
        else if (op === 'fast_forward') await harnessRequest(HARNESS_METHODS.gitPull, { folderId: workspaceId, repo, ffOnly: true })
        else if (op === 'sync') await harnessRequest(HARNESS_METHODS.gitSync, { folderId: workspaceId, repo })
        else await harnessRequest(HARNESS_METHODS.gitFetch, { folderId: workspaceId, repo })
        return true
      } catch (e) {
        setRemoteError(`${OP_FAILURE[op]}: ${errorText(e)}`)
        return false
      } finally {
        setRemoteOp(null)
        onSettled()
      }
    },
    [workspaceId, repo, onSettled]
  )

  const cancelGenerate = useCallback(() => {
    if (!generating) return
    generationSeq.current++
    setGenerating(false)
    void harnessRequest(HARNESS_METHODS.gitCancelCommitMessage, { folderId: workspaceId, repo }).catch(() => {})
  }, [generating, workspaceId, repo])

  const commit = useCallback(
    async (options: { amend?: boolean } = {}): Promise<boolean> => {
      // Committing the box's own message makes a running generation moot.
      cancelGenerate()
      setIsCommitting(true)
      setCommitError(null)
      try {
        await harnessRequest(HARNESS_METHODS.gitCommit, { folderId: workspaceId, repo, message, amend: options.amend })
        setMessage('')
        return true
      } catch (e) {
        setCommitError(errorText(e))
        return false
      } finally {
        setIsCommitting(false)
        onSettled()
      }
    },
    [cancelGenerate, workspaceId, repo, message, setMessage, onSettled]
  )

  const runPrimary = useCallback(
    async (kind: PrimaryActionKind) => {
      if (kind === 'commit') await commit()
      else if (kind === 'stage') await stageAll()
      else await runRemote(kind)
    },
    [commit, stageAll, runRemote]
  )

  const runDropdown = useCallback(
    async (kind: DropdownActionKind) => {
      if (kind === 'commit') await commit()
      else if (kind === 'amend') await commit({ amend: true })
      else if (kind === 'commit_push') {
        if (await commit()) await runRemote('push')
      } else if (kind === 'commit_sync') {
        if (await commit()) await runRemote('sync')
      } else await runRemote(kind)
    },
    [commit, runRemote]
  )

  const generate = useCallback(async () => {
    const seq = ++generationSeq.current
    setGenerating(true)
    setGenerateError(null)
    try {
      const { message: generated } = await harnessRequest(HARNESS_METHODS.gitGenerateCommitMessage, { folderId: workspaceId, repo })
      if (seq === generationSeq.current) setMessage(generated)
    } catch (e) {
      if (seq === generationSeq.current) setGenerateError(t("Couldn't generate a commit message: {error}", { error: errorText(e) }))
    } finally {
      if (seq === generationSeq.current) setGenerating(false)
    }
  }, [workspaceId, repo, setMessage])

  // Unstaging everything leaves nothing to commit, so an old commit error no longer applies.
  useEffect(() => {
    if (stagedCount === 0) setCommitError(null)
  }, [stagedCount])

  return {
    isCommitting,
    remoteOp,
    commitError,
    remoteError,
    generating,
    generateError,
    runPrimary,
    runDropdown,
    commit,
    generate,
    cancelGenerate
  }
}

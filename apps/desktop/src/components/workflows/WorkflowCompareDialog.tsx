import { useState } from 'react'
import { toast } from 'sonner'
import { HARNESS_METHODS, workflowScorecard, type Workflow, type WorkflowExperiment } from '@zomfy/protocol'
import { useWorkflowRuns } from '@/stores/workflow-runs-store'
import { formatTokens } from './WorkflowRunScorecard'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'
import { upsertWorkflowExperiment } from '@/stores/workflow-experiments-store'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { t } from '@/i18n/i18n'

// Starts a comparison: one task through the chosen saved workflows, a few trials each.

export function WorkflowCompareDialog({
  hostId,
  projectId,
  workflows,
  initial,
  onClose,
  onStarted
}: {
  hostId: HostAddress
  projectId: string
  /** Saved workflows; only those can run. */
  workflows: Workflow[]
  /** Picked to begin with (the one in the editor). */
  initial: string[]
  onClose: () => void
  onStarted: (experiment: WorkflowExperiment) => void
}) {
  const [task, setTask] = useState('')
  const [picked, setPicked] = useState<string[]>(initial.filter((id) => workflows.some((w) => w.id === id)))
  const [trials, setTrials] = useState(2)
  const [parallel, setParallel] = useState(1)
  const [autoApprove, setAutoApprove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [withoutSkills, setWithoutSkills] = useState<string[]>([])
  const history = useWorkflowRuns(hostId, projectId)
  // The skills each picked workflow's last run carried in every Claude turn: what a "without skills" arm saves.
  const skillTokens = (workflowId: string) => {
    const last = history.find((r) => r.workflowId === workflowId && r.status === 'done' && !r.without)
    const skills = last ? workflowScorecard(last).context.filter((row) => row.kind === 'skill') : []
    return skills.length ? { tokens: skills.reduce((n, r) => n + r.tokens, 0), used: skills.reduce((n, r) => n + (r.used ?? 0), 0) } : null
  }
  const chosen = picked.filter((id) => withoutSkills.includes(id))
  const runs = (picked.length + chosen.length) * trials
  const name = (id: string) => workflows.find((w) => w.id === id)?.name ?? id

  const start = async () => {
    setBusy(true)
    try {
      const experiment = await harnessRequest(
        HARNESS_METHODS.workflowExperimentStart,
        {
          projectId,
          task,
          arms: [
            ...picked.map((workflowId) => ({ workflowId, label: name(workflowId) })),
            ...chosen.map((workflowId) => ({ workflowId, label: `${name(workflowId)} without skills`, without: 'skills' as const }))
          ],
          trials,
          parallel,
          autoApprove
        },
        hostId
      )
      upsertWorkflowExperiment(hostId, experiment)
      onStarted(experiment)
    } catch (error) {
      toast.error(t('Could not start the comparison'), { description: String(error) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-workflow-compare-dialog>
        <DialogHeader>
          <DialogTitle>{t('Compare workflows')}</DialogTitle>
          <DialogDescription>
            {t('The same task through each workflow, a few times each, side by side. In a git project each run gets a worktree of its own.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">{t('Task')}</Label>
            <Textarea value={task} onChange={(e) => setTask(e.target.value)} className="min-h-24 text-xs" placeholder={t('What every run is asked to do')} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t('Workflows')}</Label>
            <div className="space-y-1">
              {workflows.map((w) => {
                const skills = picked.includes(w.id) ? skillTokens(w.id) : null
                return (
                  <div key={w.id} className="space-y-0.5">
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={picked.includes(w.id)}
                        onCheckedChange={(on) => setPicked((all) => (on === true ? [...all, w.id] : all.filter((id) => id !== w.id)))}
                      />
                      <span className="truncate">{w.name}</span>
                    </label>
                    {skills && (
                      <label className="flex items-center gap-2 pl-6 text-xs text-muted-foreground" data-workflow-compare-without>
                        <Checkbox
                          checked={withoutSkills.includes(w.id)}
                          onCheckedChange={(on) => setWithoutSkills((all) => (on === true ? [...all, w.id] : all.filter((id) => id !== w.id)))}
                        />
                        {t('Also without skills ({tokens} tokens a turn, used {used}× in its last run)', { tokens: formatTokens(skills.tokens), used: skills.used })}
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('Only saved workflows run. Make a variant with “Duplicate as a variant”, or apply a suggestion as one, and change one thing.')}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">{t('Trials each')}</Label>
              <Input type="number" min={1} max={10} value={trials} onChange={(e) => setTrials(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} className="h-8" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('Runs at once')}</Label>
              <Input type="number" min={1} max={4} value={parallel} onChange={(e) => setParallel(Math.min(4, Math.max(1, Number(e.target.value) || 1)))} className="h-8" />
            </div>
          </div>
          <label className="flex items-start gap-2">
            <Checkbox className="mt-0.5" checked={autoApprove} onCheckedChange={(on) => setAutoApprove(on === true)} data-workflow-compare-auto />
            <span className="space-y-0.5">
              <span className="block text-sm">{t("Approve the steps' commands and edits automatically")}</span>
              <span className="block text-[11px] text-muted-foreground">
                {t(
                  "Otherwise each run waits for you at its first command. Refused for workflows that work in the main checkout or the starting thread's thread. A run that would wait for your answer ends instead."
                )}
              </span>
            </span>
          </label>
          <p className="text-[11px] text-muted-foreground">
            {runs === 1
              ? t('{n} run. One trial says little: differences of a few points need many runs to tell from luck.', { n: runs })
              : t('{n} runs. One trial says little: differences of a few points need many runs to tell from luck.', { n: runs })}
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button onClick={() => void start()} disabled={busy || !task.trim() || picked.length === 0} data-workflow-compare-start>
            {runs === 1 ? t('Start {n} run', { n: runs }) : t('Start {n} runs', { n: runs })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

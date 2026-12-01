import type { ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import {
  resolveStep,
  unboundedLoops,
  workflowOutcomes,
  workflowPermissionMode,
  type Workflow,
  type WorkflowAgentProfile,
  type WorkflowDataLink,
  type WorkflowDataSource,
  type WorkflowEdge,
  type WorkflowCycle,
  type WorkflowNode,
  type WorkflowNodeConfig,
  type WorkflowParallel,
  type WorkflowPermissionMode
} from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { outcomeLabel, type WorkflowIssue } from './workflow-model'
import { CustomStepEditor } from './WorkflowCustomStepEditor'
import { WorkflowToolsEditor } from './WorkflowToolsEditor'
import { WorkflowStepAgentField } from './WorkflowStepAgentField'
import { WorkflowStepProfileField } from './WorkflowStepProfileField'
import { WorkflowDataLinkPanel, WorkflowDataPanel } from './WorkflowDataInspector'
import type { HostId } from '@/session-store'
import { UsageLimitPolicyField } from './workflow-usage-limit'
import { t } from '@/i18n/i18n'

// The side panel: the selected step's or edge's settings, else the workflow's own name and its issues.

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Choice<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <Select
      value={value}
      onValueChange={(v) => {
        const picked = options.find((o) => o.value === v)
        if (picked) onChange(picked.value)
      }}
    >
      <SelectTrigger className="h-8 w-full" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

const JOINS: Record<'review' | 'work', { value: WorkflowParallel['join']; label: string }[]> = {
  review: [
    { value: 'all', label: t('All must approve') },
    { value: 'majority', label: t('Most must approve') },
    { value: 'any', label: t('One approval is enough') }
  ],
  work: [
    { value: 'all', label: t('Wait for all; hand on every result') },
    { value: 'first', label: t('First to finish wins; stop the rest') }
  ]
}

/** How many sessions run the step at once, and how their outcomes become the step's one. */
function ParallelFields({
  kind,
  config,
  onChange
}: {
  kind: WorkflowNode['kind']
  config: WorkflowNodeConfig
  onChange: (patch: Partial<WorkflowNodeConfig>) => void
}) {
  const joins = JOINS[kind === 'review' ? 'review' : 'work']
  const count = config.parallel?.count ?? 1
  const join = joins.find((j) => j.value === config.parallel?.join)?.value ?? joins[0]!.value
  return (
    <div className="space-y-3" data-workflow-parallel-fields>
      <Field label={t('Sessions at once')} hint={kind === 'review' ? t('Independent reviewers of the same change.') : t('Each in its own worktree.')}>
        <Input
          type="number"
          min={1}
          max={8}
          value={count}
          onChange={(e) => {
            const next = Math.min(8, Math.max(1, Number(e.target.value) || 1))
            onChange({ parallel: next > 1 ? { count: next, join } : undefined })
          }}
          className="h-8 w-24"
        />
      </Field>
      {count > 1 && (
        <Field label={t('Decided by')}>
          <Choice label={t('Decided by')} value={join} onChange={(value) => onChange({ parallel: { count, join: value } })} options={joins} />
        </Field>
      )}
      {config.runBy !== 'lead' && (
        <Field
          label={t('Helper agents at once')}
          hint={t("The step's agent may split its work and spawn helpers in its folder; the harness runs at most this many at once and queues the rest. 0: no helpers.")}
        >
          <Input
            type="number"
            min={0}
            max={16}
            value={config.maxAgents ?? 0}
            data-workflow-max-agents
            onChange={(e) => {
              const next = Math.min(16, Math.max(0, Number(e.target.value) || 0))
              onChange({ maxAgents: next > 0 ? next : undefined })
            }}
            className="h-8 w-24"
          />
        </Field>
      )}
    </div>
  )
}

export function WorkflowInspector({
  hostId,
  workflow,
  agents,
  node,
  edge,
  data,
  link,
  onData,
  onLink,
  onAgentDialog,
  cycle,
  multi,
  onCycle,
  issues,
  onWorkflow,
  onNode,
  onEdge,
  onDelete,
  onSelectIssue
}: {
  hostId: HostId
  workflow: Workflow
  agents: WorkflowAgentProfile[]
  node: WorkflowNode | null
  edge: WorkflowEdge | null
  data: WorkflowDataSource | null
  link: WorkflowDataLink | null
  onData: (id: string, patch: Partial<WorkflowDataSource>) => void
  onLink: (id: string, patch: Partial<WorkflowDataLink>) => void
  /** Opens the agent editor: an agent to edit, or null for a new one (given to `forNode` once made). */
  onAgentDialog: (profile: WorkflowAgentProfile | null, forNode?: string) => void
  cycle: WorkflowCycle | null
  /** Steps selected together (Shift+click or drag a box). */
  multi: number
  onCycle: (id: string, patch: { label?: string; maxRounds?: number }) => void
  issues: WorkflowIssue[]
  onWorkflow: (patch: Partial<Pick<Workflow, 'name' | 'description' | 'skipLoopConfirm' | 'permissionMode' | 'onUsageLimit'>>) => void
  onNode: (id: string, patch: Partial<Omit<WorkflowNode, 'config'>> & { config?: Partial<WorkflowNodeConfig> }) => void
  onEdge: (id: string, patch: Partial<Pick<WorkflowEdge, 'outcome' | 'session'>>) => void
  onDelete: () => void
  onSelectIssue: (issue: WorkflowIssue) => void
}) {
  const label = (id: string) => workflow.nodes.find((n) => n.id === id)?.label ?? '?'
  const unbounded = unboundedLoops(workflow)
  const backs = cycle ? workflow.edges.filter((e) => cycle.backEdgeIds.includes(e.id)) : []
  // The loop a step starts or an arrow closes, under that step's or arrow's own fields.
  const loopPanel = cycle && (
    <div className="space-y-4" data-workflow-inspector="cycle">
      <div className="space-y-1 text-xs text-muted-foreground" data-workflow-cycle-source>
        <p>
          {backs.length > 1
            ? t('The arrows back to “{name}” make this cycle; it frames the {n} steps a round repeats.', { name: label(cycle.id), n: cycle.nodeIds.length })
            : t('The arrow back to “{name}” makes this cycle; it frames the {n} steps a round repeats.', { name: label(cycle.id), n: cycle.nodeIds.length })}
        </p>
        <ul className="list-disc pl-4">
          {backs.map((e) => (
            <li key={e.id}>
              {label(e.from)} → {label(e.to)} ({outcomeLabel(e.outcome)})
            </li>
          ))}
        </ul>
      </div>
      <Field label={t('Cycle name')}>
        <Input value={cycle.label} onChange={(e) => onCycle(cycle.id, { label: e.target.value })} className="h-8" />
      </Field>
      <Field
        label={t('Round limit')}
        hint={t("Each return to the loop's first step is a round. Past the limit the loop is handed up to the loop around it to rethink (the outermost asks you). Empty: no limit.")}
      >
        <Input
          type="number"
          min={1}
          max={50}
          placeholder={t('No limit')}
          value={cycle.maxRounds ?? ''}
          onChange={(e) => onCycle(cycle.id, { maxRounds: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value) || 1) })}
          className="h-8 w-28"
        />
      </Field>
    </div>
  )
  const withLoop = (panel: ReactNode) =>
    loopPanel ? (
      <div className="space-y-6">
        {panel}
        <div className="border-t border-border pt-4">{loopPanel}</div>
      </div>
    ) : (
      panel
    )

  if (data) return <WorkflowDataPanel workflow={workflow} source={data} onChange={(patch) => onData(data.id, patch)} onDelete={onDelete} />
  if (link) return <WorkflowDataLinkPanel workflow={workflow} link={link} onChange={(patch) => onLink(link.id, patch)} onDelete={onDelete} />

  if (loopPanel && !node && !edge) return loopPanel

  if (multi > 1) {
    return (
      <p className="text-xs text-muted-foreground" data-workflow-inspector="multi">
        {t('{n} steps selected. Drag one to move them together; Delete removes them.', { n: multi })}
      </p>
    )
  }

  if (node) {
    const c = node.config
    const set = (config: Partial<WorkflowNodeConfig>) => onNode(node.id, { config })
    const usesProfile = !!c.profileId && c.runBy !== 'lead'
    const linked = (workflow.dataLinks ?? []).flatMap((l) => {
      const source = l.nodeId === node.id ? workflow.data?.find((d) => d.id === l.dataId) : undefined
      return source ? [{ link: l, source }] : []
    })
    return withLoop(
      <div className="space-y-4" data-workflow-inspector="node">
        <Field label={t('Step name')}>
          <Input value={node.label} onChange={(e) => onNode(node.id, { label: e.target.value })} className="h-8" />
        </Field>
        {(node.kind === 'agent' || node.kind === 'review' || (node.kind === 'custom' && c.runner !== 'command')) && (
          <Field label={t('Run by')} hint={t('Your thread (the one the run was started from) plans or checks itself, with what it knows from the conversation.')}>
            <Choice
              label={t('Run by')}
              value={c.runBy ?? 'session'}
              onChange={(runBy) => set({ runBy: runBy === 'lead' ? 'lead' : undefined })}
              options={[
                { value: 'session', label: t('A session for this step') },
                { value: 'lead', label: t('Your thread') }
              ]}
            />
          </Field>
        )}
        {(node.kind === 'agent' || node.kind === 'review') && c.runBy !== 'lead' && (
          <WorkflowStepProfileField
            node={node}
            agents={agents}
            onNew={() => onAgentDialog(null, node.id)}
            onEdit={(profile) => onAgentDialog(profile)}
            onPick={(profile) => {
              if (profile) {
                set({ profileId: profile.id })
                return
              }
              // Back to its own settings: it keeps what the agent gave it, now editable here.
              const { profileId: _, local: __, ...own } = resolveStep(node, agents).config
              onNode(node.id, { config: { ...own, profileId: undefined, local: undefined } })
            }}
          />
        )}
        {(node.kind === 'agent' || node.kind === 'review' || (node.kind === 'custom' && c.runner !== 'command')) &&
          c.runBy !== 'lead' &&
          !usesProfile && <WorkflowStepAgentField hostId={hostId} agent={c.agent} onChange={(agent) => set({ agent })} />}
        <Field label={t('Phase')} hint={t("The step's part in its cycle's Plan-Do-Check-Act.")}>
          <Choice
            label={t('Phase')}
            value={node.phase ?? 'auto'}
            onChange={(phase) => onNode(node.id, { phase: phase === 'auto' ? undefined : phase })}
            options={[
              { value: 'auto', label: t('Auto') },
              { value: 'plan', label: t('P · Plan') },
              { value: 'do', label: t('D · Do') },
              { value: 'check', label: t('C · Check') },
              { value: 'act', label: t('A · Act') }
            ]}
          />
        </Field>
        {node.kind === 'custom' && (
          <Field label={t('Done by')}>
            <Choice
              label={t('Done by')}
              value={c.runner ?? 'agent'}
              onChange={(runner) => set({ runner })}
              options={[
                { value: 'agent', label: t('An agent session') },
                { value: 'command', label: t('A command') }
              ]}
            />
          </Field>
        )}
        {(node.kind === 'agent' || node.kind === 'review' || (node.kind === 'custom' && c.runner !== 'command')) && (
          <>
            {!usesProfile && (
              <Field label={t('Role')} hint={t('Who the session acts as; it opens its prompt.')}>
                <Input value={c.role ?? ''} onChange={(e) => set({ role: e.target.value })} className="h-8" />
              </Field>
            )}
            <Field
              label={usesProfile ? t('Instructions for this step') : t('Instructions')}
              hint={usesProfile ? t("Added after the agent's own instructions.") : t("Added to the run's task and the previous step's handoff.")}
            >
              <Textarea value={c.prompt ?? ''} onChange={(e) => set({ prompt: e.target.value })} className="min-h-28 text-xs" />
            </Field>
          </>
        )}
        {node.kind === 'agent' && (
          <>
            <Field label={t('Session')} hint={t('Keep: the same thread across rounds, so it remembers the reviews.')}>
              <Choice
                label={t('Session')}
                value={c.session ?? 'keep'}
                onChange={(session) => set({ session })}
                options={[
                  { value: 'keep', label: t('Keep across rounds') },
                  { value: 'fresh', label: t('Fresh each time') }
                ]}
              />
            </Field>
            <Field label={t('Runs in')}>
              <Choice
                label={t('Runs in')}
                value={c.workspace ?? 'run-worktree'}
                onChange={(workspace) => set({ workspace })}
                options={[
                  { value: 'run-worktree', label: t('A worktree made for the run') },
                  { value: 'main', label: t("The project's main workspace") }
                ]}
              />
            </Field>
          </>
        )}
        {node.kind === 'review' && (
          <Field label={t('Round limit')} hint={t('After this many sends-back the loop is handed up to rethink. Empty: no limit.')}>
            <Input
              type="number"
              min={1}
              max={50}
              placeholder={t('No limit')}
              value={c.maxRounds ?? ''}
              onChange={(e) => set({ maxRounds: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)) })}
              className="h-8 w-24"
            />
          </Field>
        )}
        {node.kind === 'check' && (
          <Field label={t('Failure limit')} hint={t('After this many failures the loop is handed up to rethink. Empty: no limit.')}>
            <Input
              type="number"
              min={1}
              max={50}
              placeholder={t('No limit')}
              value={c.maxRounds ?? ''}
              onChange={(e) => set({ maxRounds: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)) })}
              className="h-8 w-24"
            />
          </Field>
        )}
        {(node.kind === 'agent' || node.kind === 'review' || (node.kind === 'custom' && c.runner !== 'command')) && (
          <>
            <ParallelFields kind={node.kind} config={c} onChange={set} />
            {!usesProfile && (
              <WorkflowToolsEditor
                hostId={hostId}
                tools={c.tools}
                claude={c.runBy === 'lead' || (c.agent ?? 'claude') === 'claude'}
                onChange={(tools) => set({ tools })}
              />
            )}
          </>
        )}
        {node.kind === 'custom' && c.runner === 'command' && (
          <Field label={t('Command')} hint="Runs in the run's workspace; {{key}} fills in a field.">
            <Input value={c.command ?? ''} onChange={(e) => set({ command: e.target.value })} className="h-8 font-mono text-xs" />
          </Field>
        )}
        {node.kind === 'custom' && <CustomStepEditor config={c} onChange={set} />}
        {node.kind === 'check' && (
          <Field label={t('Command')} hint={t("Runs in the run's workspace; exit code 0 passes.")}>
            <Input
              value={c.command ?? ''}
              placeholder="bun test"
              onChange={(e) => set({ command: e.target.value })}
              className="h-8 font-mono text-xs"
            />
          </Field>
        )}
        {node.kind === 'human' && (
          <div className="flex items-start justify-between gap-3" data-workflow-ask-lead>
            <div className="space-y-0.5">
              <div className="text-xs font-medium">{t('Ask your thread first')}</div>
              <p className="text-[11px] text-muted-foreground">{t('The thread that started the run answers; only what is your call comes to you.')}</p>
            </div>
            <Switch checked={c.askLeadFirst === true} onCheckedChange={(on) => set({ askLeadFirst: on || undefined })} aria-label={t('Ask your thread first')} />
          </div>
        )}
        {node.kind === 'human' && (
          <Field label={t('Question')} hint={t('Shown in the run; your answer goes back to the step that asked.')}>
            <Textarea value={c.question ?? ''} onChange={(e) => set({ question: e.target.value })} className="min-h-20 text-xs" />
          </Field>
        )}
        {node.kind === 'end' && (
          <Field label={t('Run ends as')}>
            <Choice
              label={t('Run ends as')}
              value={c.result ?? 'done'}
              onChange={(result) => set({ result })}
              options={[
                { value: 'done', label: t('Done') },
                { value: 'failed', label: t('Failed') }
              ]}
            />
          </Field>
        )}
        {node.kind !== 'start' && node.kind !== 'end' && node.kind !== 'human' && (
          <Field label={t('Data')} hint={t('Drag from a data card onto this step to give it access; it may use nothing else the workflow lists.')}>
            {linked.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">{t('None.')}</p>
            ) : (
              <ul className="space-y-0.5 text-xs" data-workflow-step-data>
                {linked.map(({ link: l, source }) => (
                  <li key={l.id}>
                    {source.name}
                    {source.localOnly ? t(' (local only)') : ''} <span className="text-muted-foreground">· {l.write ? t('reads and writes') : t('reads')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        )}
        {node.kind !== 'start' && (
          <Button variant="outline" size="sm" onClick={onDelete}>
            <Trash2 className="size-3.5" />
            {t('Delete step')}
          </Button>
        )}
      </div>
    )
  }

  if (edge) {
    const from = workflow.nodes.find((n) => n.id === edge.from)
    const to = workflow.nodes.find((n) => n.id === edge.to)
    const options = from ? workflowOutcomes(from) : []
    return withLoop(
      <div className="space-y-4" data-workflow-inspector="edge">
        <p className="text-xs text-muted-foreground">
          {(() => {
            const [before, between, after] = t('From {from} to {to}').split(/\{(?:from|to)\}/)
            return (
              <>
                {before}
                <span className="font-medium text-foreground">{from?.label}</span>
                {between}
                <span className="font-medium text-foreground">{to?.label}</span>
                {after}
              </>
            )
          })()}
        </p>
        <Field label={t('Taken when the step ends in')} hint={t("The harness follows only the edge that matches the step's outcome.")}>
          <Choice
            label={t('Outcome')}
            value={edge.outcome}
            onChange={(outcome) => onEdge(edge.id, { outcome })}
            options={options.map((o) => ({ value: o, label: outcomeLabel(o) }))}
          />
        </Field>
        <div className="flex items-start justify-between gap-3" data-workflow-edge-continue>
          <div className="space-y-0.5">
            <div className="text-xs font-medium">{t('Continue in the same thread')}</div>
            <p className="text-[11px] text-muted-foreground">
              {t(
                "The next step goes on in this step's thread instead of starting fresh with a summary: nothing is lost in a handoff, but the context keeps growing. Both steps need the same agent and one session each."
              )}
            </p>
          </div>
          <Switch
            checked={edge.session === 'continue'}
            onCheckedChange={(on) => onEdge(edge.id, { session: on ? 'continue' : undefined })}
            aria-label={t('Continue in the same thread')}
          />
        </div>
        <Button variant="outline" size="sm" onClick={onDelete}>
          <Trash2 className="size-3.5" />
          {t('Delete edge')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4" data-workflow-inspector="workflow">
      <Field label={t('Workflow name')}>
        <Input value={workflow.name} onChange={(e) => onWorkflow({ name: e.target.value })} className="h-8" />
      </Field>
      <Field label={t('Description')}>
        <Textarea value={workflow.description ?? ''} onChange={(e) => onWorkflow({ description: e.target.value })} className="min-h-16 text-xs" />
      </Field>
      <div data-workflow-permission-mode>
        <Field label={t('Approvals')} hint={permissionModeHint(workflowPermissionMode(workflow))}>
          <Choice
            label={t('Approvals')}
            value={workflowPermissionMode(workflow)}
            onChange={(mode) => onWorkflow({ permissionMode: mode === 'auto' ? undefined : mode })}
            options={[
              { value: 'auto', label: t('Automatic') },
              { value: 'acceptEdits', label: t('Ask me before commands') },
              { value: 'default', label: t('Ask me for everything') },
              { value: 'bypassPermissions', label: t('Allow everything') }
            ]}
          />
        </Field>
      </div>
      <Field label={t('On usage limit')}>
        <UsageLimitPolicyField hostId={hostId} value={workflow.onUsageLimit} onChange={(onUsageLimit) => onWorkflow({ onUsageLimit })} allowDefault />
      </Field>
      {unbounded.length > 0 && (
        <div className="space-y-2" data-workflow-unbounded>
          <p className="text-xs text-muted-foreground">{t('No round limit: {names}.', { names: unbounded.map((c) => c.label).join(', ') })}</p>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="workflow-loop-confirm" className="text-xs font-normal">
              {t('Ask before each run starts')}
            </Label>
            <Switch
              id="workflow-loop-confirm"
              checked={!workflow.skipLoopConfirm}
              onCheckedChange={(ask) => onWorkflow({ skipLoopConfirm: ask ? undefined : true })}
            />
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <Label className="text-xs">{t('Checks')}</Label>
        {issues.length === 0 ? (
          <p className="text-xs text-status-success">{t('Ready to run.')}</p>
        ) : (
          <ul className="space-y-1" data-workflow-issues>
            {issues.map((issue, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-xs hover:bg-accent"
                  onClick={() => onSelectIssue(issue)}
                >
                  <span
                    className={
                      issue.level === 'error'
                        ? 'mt-1 size-1.5 shrink-0 rounded-full bg-destructive'
                        : 'mt-1 size-1.5 shrink-0 rounded-full bg-status-warning'
                    }
                  />
                  <span>{issue.message}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {t(
          "Drag from a step's right handle to another step to add an edge; select a step or edge to edit it. Delete removes the selection."
        )}
      </p>
    </div>
  )
}

function permissionModeHint(mode: WorkflowPermissionMode): string {
  switch (mode) {
    case 'auto':
      return t('Claude judges each action and blocks risky ones; the steps never wait on you.')
    case 'acceptEdits':
      return t('Steps change files freely; a command waits for your approval in its thread.')
    case 'default':
      return t('Every file change and command waits for your approval in its thread.')
    case 'bypassPermissions':
      return t('Steps do anything without a check. Only for a sandbox or a throwaway copy.')
  }
}

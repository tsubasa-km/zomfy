import { useMemo, useState } from 'react'
import { sameFormValue } from '@/lib/use-save-state'
import {
  HARNESS_METHODS,
  isChatAgentId,
  type AutomationSchedulePreset,
  type Master,
  type ChatEffort,
  type ChatPermissionMode
} from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allProjects, allFolders, useStore } from '@/session-store'
import { type HostAddress, LOCAL_HOST } from '@/daemon/hosts'
import { selectAutomation, type HostedAutomation } from '@/stores/automation-store'
import { useChatAgents } from '@/lib/chat-agents'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field, ToggleRow } from './editor-fields'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/i18n/i18n'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { useMaster } from '@/features/master'
import {
  ANY,
  automationInputOf,
  initialAutomationDraft,
  type AutomationDraft,
  type MasterPreset,
  type DraftTriggerKind
} from '@/lib/automation-draft'
import { masterDraftProblem, type MasterAutomationDraft } from '@/lib/master-automation'
import { MasterAutomationFields } from './MasterAutomationFields'

// Fields follow Orca's AutomationEditorDialog (prompt, schedule picker, workspace, agent,
// reuse session); event triggers are the harness's addition. With the Master (Settings → Master), it
// makes the Master's schedule or source trigger: the run is in the Master's home with its agent.

type TriggerKind = DraftTriggerKind
const TRIGGER_LABEL: Record<TriggerKind, string> = {
  schedule: t('On a schedule'),
  'workspace-created': t('When a worktree is created'),
  'agent-finished': t('When an agent finishes a turn')
}
const PRESET_LABEL: Record<AutomationSchedulePreset, string> = {
  hourly: t('Hourly'),
  daily: t('Daily'),
  weekdays: t('Weekdays'),
  weekly: t('Weekly')
}
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const EFFORTS: ChatEffort[] = ['low', 'medium', 'high', 'xhigh', 'max']
const PERMISSION_LABEL: Record<ChatPermissionMode, string> = {
  default: t('Ask before acting'),
  acceptEdits: t('Accept edits'),
  plan: t('Plan only'),
  auto: t('Auto'),
  bypassPermissions: t('Bypass permissions')
}
const TRIGGER_KINDS: TriggerKind[] = ['schedule', 'workspace-created', 'agent-finished']
const PRESETS: AutomationSchedulePreset[] = ['hourly', 'daily', 'weekdays', 'weekly']
const PERMISSION_MODES: ChatPermissionMode[] = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions']
export function AutomationEditorDialog({
  open,
  existing,
  defaultFolder: defaultFolder,
  masterPreset = null,
  onOpenChange
}: {
  open: boolean
  existing: HostedAutomation | null
  defaultFolder: { id: string; hostId: HostAddress } | null
  /** A new automation for the Master: a schedule or a source trigger. */
  masterPreset?: { master: Master; mode: 'schedule' | 'trigger' } | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-automation-editor>
        {open ? (
          <EditorBody existing={existing} defaultFolder={defaultFolder} masterPreset={masterPreset} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

/** The Master an automation belongs to: as it was opened for, or the saved automation's. */
function useMasterPreset(existing: HostedAutomation | null, masterPreset: { master: Master; mode: 'schedule' | 'trigger' } | null): MasterPreset | null {
  const current = useMaster((s) => s.master)
  if (masterPreset) return masterPreset
  if (!existing?.master) return null
  const master = current ?? {
    agent: existing.agent,
    homeFolderId: existing.folderId ?? '',
    permissionMode: existing.permissionMode
  }
  return { master, mode: existing.trigger.kind === 'schedule' ? 'schedule' : 'trigger' }
}

function EditorBody({
  existing,
  defaultFolder: defaultFolder,
  masterPreset,
  onDone
}: {
  existing: HostedAutomation | null
  defaultFolder: { id: string; hostId: HostAddress } | null
  masterPreset: { master: Master; mode: 'schedule' | 'trigger' } | null
  onDone: () => void
}) {
  const preset = useMasterPreset(existing, masterPreset)
  const [initialDraft] = useState<AutomationDraft>(() => initialAutomationDraft(existing, defaultFolder, LOCAL_HOST, preset))
  const [draft, setDraft] = useState<AutomationDraft>(initialDraft)
  // An automation already saved is saved again only when something differs.
  const dirty = !existing || !sameFormValue(initialDraft, draft)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hosts = useStore((s) => s.hosts)
  const patch = (change: Partial<AutomationDraft>) => setDraft((d) => ({ ...d, ...change }))
  const patchMaster = (change: Partial<MasterAutomationDraft>) => setDraft((d) => (d.master ? { ...d, master: { ...d.master, ...change } } : d))
  const master = draft.master
  const showSchedule = master ? master.mode === 'schedule' : draft.triggerKind === 'schedule'
  const masterProblem = master ? masterDraftProblem(master) : null
  const { agents } = useChatAgents(draft.hostId)
  const readyAgents = agents.filter((a) => a.id !== 'claude' && a.status === 'ready')
  const connectedHosts = Object.values(hosts).filter((h) => h.connection.kind === 'connected')
  const folders = useMemo(
    () => allFolders({ hosts }).filter((w) => w.hostId === draft.hostId),
    [hosts, draft.hostId]
  )
  useProjectCatalog()
  const projects = useMemo(() => allProjects(hosts).filter((p) => p.hostId === draft.hostId), [hosts, draft.hostId])

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const input = automationInputOf(draft)
      const saved = existing
        ? await harnessRequest(HARNESS_METHODS.automationUpdate, { id: existing.id, patch: input }, existing.hostId)
        : await harnessRequest(HARNESS_METHODS.automationCreate, { input }, draft.hostId)
      selectAutomation(saved.id)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  const time = `${String(draft.schedule.hour).padStart(2, '0')}:${String(draft.schedule.minute).padStart(2, '0')}`
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {master
            ? existing
              ? master.mode === 'schedule'
                ? t('Edit schedule')
                : t('Edit trigger')
              : master.mode === 'schedule'
                ? t('New schedule')
                : t('New trigger')
            : existing
              ? t('Edit automation')
              : t('New automation')}
        </DialogTitle>
        <DialogDescription>
          {t('The host runs it, in a thread you can open from its run history, even while this window is closed.')}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <Field label={t('Name')}>
          <Input
            value={draft.name}
            placeholder={t('Morning triage')}
            data-automation-field="name"
            onChange={(e) => patch({ name: e.target.value })}
          />
        </Field>
        <Field label={t('Prompt')}>
          <Textarea
            value={draft.prompt}
            rows={5}
            placeholder={t('Summarize what changed since yesterday and list anything that needs me.')}
            data-automation-field="prompt"
            onChange={(e) => patch({ prompt: e.target.value })}
          />
        </Field>
        {connectedHosts.length > 1 && !existing && !master ? (
          <Field label={t('Host')}>
            <Select
              value={draft.hostId}
              onValueChange={(hostId) => patch({ hostId, folderId: '', projectId: ANY })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {connectedHosts.map((h) => (
                  <SelectItem key={h.id} value={h.id}>
                    {h.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        {master ? (
          <MasterAutomationFields draft={master} isNew={!existing} onChange={patchMaster} />
        ) : (
        <Field label={t('Trigger')}>
          <Select
            value={draft.triggerKind}
            onValueChange={(value) => {
              const kind = TRIGGER_KINDS.find((k) => k === value)
              if (kind) patch({ triggerKind: kind })
            }}
          >
            <SelectTrigger className="w-full" data-automation-field="trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {TRIGGER_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {TRIGGER_LABEL[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        )}
        {showSchedule ? (
          <div className="grid grid-cols-3 gap-3">
            <Field label={t('Cadence')}>
              <Select
                value={draft.schedule.preset}
                onValueChange={(value) => {
                  const preset = PRESETS.find((p) => p === value)
                  if (preset) patch({ schedule: { ...draft.schedule, preset } })
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {PRESETS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {PRESET_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {draft.schedule.preset === 'weekly' ? (
              <Field label={t('Day')}>
                <Select
                  value={String(draft.schedule.dayOfWeek)}
                  onValueChange={(value) => patch({ schedule: { ...draft.schedule, dayOfWeek: Number(value) } })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {DAY_NAMES.map((day, index) => (
                      <SelectItem key={day} value={String(index)}>
                        {t(day)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Field label={draft.schedule.preset === 'hourly' ? t('Minute') : t('Time')}>
              {draft.schedule.preset === 'hourly' ? (
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={draft.schedule.minute}
                  onChange={(e) => patch({ schedule: { ...draft.schedule, minute: Number(e.target.value) || 0 } })}
                />
              ) : (
                <Input
                  type="time"
                  value={time}
                  data-automation-field="time"
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(':').map(Number)
                    patch({ schedule: { ...draft.schedule, hour: h ?? 0, minute: m ?? 0 } })
                  }}
                />
              )}
            </Field>
          </div>
        ) : null}
        {master ? null : draft.triggerKind === 'workspace-created' ? (
          <Field label={t('Project')} hint={t('The run uses the new worktree.')}>
            <Select value={draft.projectId} onValueChange={(projectId) => patch({ projectId })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={ANY}>{t('Any project')}</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {projectLabel(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Field
            label={t('Folder')}
            hint={draft.triggerKind === 'agent-finished' ? t('The run goes to the folder whose agent finished.') : undefined}
          >
            <Select value={draft.folderId} onValueChange={(folderId) => patch({ folderId: folderId })}>
              <SelectTrigger className="w-full" data-automation-field="workspace">
                <SelectValue placeholder={t('Pick a folder')} />
              </SelectTrigger>
              <SelectContent position="popper">
                {draft.triggerKind === 'agent-finished' ? <SelectItem value={ANY}>{t('Any folder')}</SelectItem> : null}
                {folders.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.displayName || w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <div className={master ? 'hidden' : 'grid grid-cols-2 gap-3'}>
          {master ? null : (
          <Field label={t('Agent')}>
            <Select value={draft.agent} onValueChange={(value) => isChatAgentId(value) && patch({ agent: value })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="claude">
                  <TuiAgentIcon agent="claude" size={14} />
                  Claude
                </SelectItem>
                {readyAgents.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    <TuiAgentIcon agent={a.id} size={14} />
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          )}
          {/* A Master run is a turn in its one conversation, on the conversation's own settings. */}
          {!master && draft.agent === 'claude' ? (
            <Field label={t('Effort')}>
              <Select
                value={draft.effort}
                onValueChange={(value) => {
                  const effort = EFFORTS.find((e) => e === value)
                  patch({ effort: effort ?? 'default' })
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="default">{t("Claude's default")}</SelectItem>
                  {EFFORTS.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
        {master ? null : (
          <Field
            label={t('Permissions')}
            hint={t('Asks go to an open window; with none open they are denied, so unattended runs need a mode that does not ask.')}
          >
            <Select
              value={draft.permissionMode}
              onValueChange={(value) => {
                const mode = PERMISSION_MODES.find((m) => m === value)
                if (mode) patch({ permissionMode: mode })
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {PERMISSION_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PERMISSION_LABEL[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {master ? null : (
          <ToggleRow
            label={t("Continue the previous run's thread")}
            checked={draft.reuseSession}
            onChange={(reuseSession) => patch({ reuseSession })}
          />
        )}
        {showSchedule ? (
          <Field label={t('Skip a run missed by more than (minutes)')}>
            <Input
              type="number"
              min={1}
              value={draft.graceMinutes}
              onChange={(e) => patch({ graceMinutes: e.target.value })}
              className="w-32"
            />
          </Field>
        ) : null}
        <ToggleRow label={t('Enabled')} checked={draft.enabled} onChange={(enabled) => patch({ enabled })} />
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
        {masterProblem ? (
          <p className="text-xs text-muted-foreground" data-automation-problem={masterProblem}>
            {masterProblem === 'ref' ? t('Name the place results go to.') : t('Create a webhook URL first.')}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          {t('Cancel')}
        </Button>
        <Button disabled={saving || !dirty || masterProblem !== null} data-automation-save onClick={() => void save()}>
          {saving ? t('Saving…') : existing ? t('Save') : t('Create')}
        </Button>
      </DialogFooter>
    </>
  )
}

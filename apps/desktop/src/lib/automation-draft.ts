import {
  AUTOMATION_DEFAULT_GRACE_MINUTES,
  automationScheduleFields,
  buildAutomationRrule,
  type Automation,
  type AutomationInput,
  type AutomationScheduleFields,
  type AutomationSourceTriggerKind,
  type AutomationTrigger,
  type Master,
  type ChatAgentId,
  type ChatEffort,
  type ChatPermissionMode
} from '@zomfy/protocol'
import { initialMasterDraft, masterTargetOf, sourceTriggerOf, type MasterAutomationDraft } from './master-automation'

// The automation editor's draft as pure functions (components/automations/AutomationEditorDialog.tsx),
// for a plain automation and for the Master's schedule or trigger.

export type DraftTriggerKind = Exclude<AutomationTrigger['kind'], AutomationSourceTriggerKind>

/** Select values cannot be empty strings; this stands for "any". */
export const ANY = '__any__'

export interface AutomationDraft {
  hostId: string
  name: string
  prompt: string
  agent: ChatAgentId
  effort: ChatEffort | 'default'
  permissionMode: ChatPermissionMode
  triggerKind: DraftTriggerKind
  schedule: AutomationScheduleFields
  folderId: string
  projectId: string
  reuseSession: boolean
  enabled: boolean
  graceMinutes: string
  /** The Master's automation: runs in the Master's home with its agent. */
  master: MasterAutomationDraft | null
}

/** An automation made for the Master: its agent, home and mode (a schedule or a trigger). */
export interface MasterPreset {
  master: Pick<Master, 'agent' | 'homeFolderId' | 'permissionMode'>
  mode: 'schedule' | 'trigger'
}

export function initialAutomationDraft(
  existing: (Automation & { hostId: string }) | null,
  defaultFolder: { id: string; hostId: string } | null,
  localHost: string,
  preset: MasterPreset | null = null
): AutomationDraft {
  const trigger = existing?.trigger
  const master = preset ? initialMasterDraft(preset.mode, existing) : null
  return {
    hostId: existing?.hostId ?? (preset ? localHost : (defaultFolder?.hostId ?? localHost)),
    name: existing?.name ?? '',
    prompt: existing?.prompt ?? '',
    agent: existing?.agent ?? preset?.master.agent ?? 'claude',
    effort: existing ? (existing.effort ?? 'default') : 'low',
    permissionMode: existing?.permissionMode ?? preset?.master.permissionMode ?? 'default',
    triggerKind: trigger?.kind === 'workspace-created' || trigger?.kind === 'agent-finished' ? trigger.kind : 'schedule',
    schedule: (trigger?.kind === 'schedule' && automationScheduleFields(trigger.rrule)) || {
      preset: 'weekdays',
      hour: 9,
      minute: 0,
      dayOfWeek: 1
    },
    folderId: preset
      ? preset.master.homeFolderId
      : ((trigger?.kind === 'agent-finished' ? trigger.folderId : existing?.folderId) ??
        (existing ? ANY : (defaultFolder?.id ?? ''))),
    projectId: (trigger?.kind === 'workspace-created' ? trigger.projectId : null) ?? ANY,
    reuseSession: existing?.reuseSession ?? false,
    enabled: existing?.enabled ?? true,
    graceMinutes: String(existing?.missedRunGraceMinutes ?? AUTOMATION_DEFAULT_GRACE_MINUTES),
    master
  }
}

export function automationInputOf(d: AutomationDraft): AutomationInput {
  const folderId = d.folderId && d.folderId !== ANY ? d.folderId : null
  const grace = Number(d.graceMinutes)
  const schedule = d.master ? d.master.mode === 'schedule' : d.triggerKind === 'schedule'
  const trigger: AutomationTrigger = schedule
    ? { kind: 'schedule', rrule: buildAutomationRrule(d.schedule) }
    : d.master
      ? sourceTriggerOf(d.master)
      : d.triggerKind === 'workspace-created'
        ? { kind: 'workspace-created', projectId: d.projectId === ANY ? null : d.projectId }
        : { kind: 'agent-finished', folderId }
  return {
    name: d.name,
    prompt: d.prompt,
    agent: d.agent,
    effort: d.agent === 'claude' && d.effort !== 'default' ? d.effort : null,
    permissionMode: d.permissionMode,
    trigger,
    // The Master's runs are always in its home.
    folderId: d.master || schedule ? folderId : null,
    reuseSession: d.reuseSession,
    enabled: d.enabled,
    ...(Number.isFinite(grace) && grace > 0 ? { missedRunGraceMinutes: grace } : {}),
    ...(d.master ? { master: masterTargetOf(d.master) } : {})
  }
}

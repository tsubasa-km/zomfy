import { automationScheduleFields, type AutomationSourceTrigger, type AutomationTrigger } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'

// How an automation's trigger reads, on the Automations page and in a bot's settings.

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** The protocol's describeAutomationSchedule, in the window's language. */
function describeSchedule(rrule: string): string {
  const fields = automationScheduleFields(rrule)
  if (!fields) return t('Custom schedule')
  const minute = String(fields.minute).padStart(2, '0')
  const time = `${String(fields.hour).padStart(2, '0')}:${minute}`
  if (fields.preset === 'hourly') return t('Hourly at :{minute}', { minute })
  if (fields.preset === 'daily') return t('Daily at {time}', { time })
  if (fields.preset === 'weekdays') return t('Weekdays at {time}', { time })
  return t('{day}s at {time}', { day: t(DAY_NAMES[fields.dayOfWeek] ?? 'Monday'), time })
}

export function triggerLabel(trigger: AutomationTrigger, names: Map<string, string>): string {
  if (trigger.kind === 'schedule') return describeSchedule(trigger.rrule)
  if (trigger.kind === 'workspace-created') {
    return t('When a workspace is created in {project}', {
      project: trigger.projectId ? (names.get(trigger.projectId) ?? t('a removed project')) : t('any project')
    })
  }
  if (trigger.kind !== 'agent-finished') return sourceTriggerLabel(trigger)
  return t('When an agent finishes in {workspace}', {
    workspace: trigger.workspaceId ? (names.get(trigger.workspaceId) ?? t('a removed workspace')) : t('any workspace')
  })
}

const SOURCE_TRIGGER_LABEL: Record<AutomationSourceTrigger['kind'], string> = {
  'discord-message': t('Discord'),
  'slack-message': t('Slack'),
  'github-event': t('GitHub'),
  'linear-event': t('Linear'),
  webhook: t('Webhook')
}

function sourceTriggerLabel(trigger: AutomationSourceTrigger): string {
  const kinds = trigger.kinds.length ? trigger.kinds.join(', ') : t('any event')
  return t('On {source}: {kinds}', { source: SOURCE_TRIGGER_LABEL[trigger.kind], kinds })
}

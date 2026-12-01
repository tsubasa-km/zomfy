import { toast } from 'sonner'
import type { HostEntry } from '@/session-store'
import { updateHostSettings, useHostSettings } from '@/stores/host-settings-store'
import { UsageLimitPolicyField } from '@/components/workflows/workflow-usage-limit'
import { SettingsRow } from './settings-form-controls'
import { t } from '@/i18n/i18n'

/** One host's default for what a workflow run does when a step hits its usage limit (docs/specs/workflow-usage-limits.md). */
export function WorkflowUsageLimitRow({ host }: { host: HostEntry }) {
  const settings = useHostSettings(host.id)
  const label = t('On usage limit · {host}', { host: host.label })
  return (
    <SettingsRow
      label={label}
      keywords={['workflow', 'usage', 'limit', 'rate', 'fallback', 'codex', 'claude']}
      control={
        settings ? (
          <span className="block w-64" data-workflow-usage-limit-default={host.id}>
            <UsageLimitPolicyField
              hostId={host.id}
              value={settings.workflowUsageLimit}
              allowDefault={false}
              onChange={(workflowUsageLimit) =>
                void updateHostSettings(host.id, { workflowUsageLimit }).catch(() => toast.error(t("Couldn't save the setting")))
              }
            />
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{host.connection.kind === 'connected' ? t('Loading…') : t('Host offline')}</span>
        )
      }
    />
  )
}

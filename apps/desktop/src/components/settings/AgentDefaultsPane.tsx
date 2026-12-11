import { useStore } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { setSetting, useSetting } from '@/stores/settings-store'
import { useChatAgents } from '@/lib/chat-agents'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MODES as PERMISSION_MODES, permissionModeLabel } from '@/components/native-chat/NativeChatPermissionModePicker'
import { SettingsRow } from './settings-form-controls'
import { sortedHosts } from './HostsPane'
import { ThreadTitleRow } from './ThreadTitleSettings'
import { t } from '@/i18n/i18n'

// The settings that apply whatever agent a thread runs (docs/specs/per-agent-settings.md), apart
// from the Agents page, where each agent has its own section.

/** Orca's default-agent picker, over the chat agents this computer can run. */
function DefaultAgentSelect() {
  const value = useSetting('defaultChatAgent')
  const ready = useChatAgents(LOCAL_HOST).agents.filter((a) => a.status === 'ready')
  const options = ready.some((a) => a.id === 'claude') ? ready : [{ id: 'claude' as const, label: 'Claude' }, ...ready]
  return (
    <Select value={value} onValueChange={(v) => setSetting('defaultChatAgent', v)}>
      <SelectTrigger className="h-8 w-48" aria-label={t('Default agent')} data-default-agent>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((a) => (
          <SelectItem key={a.id} value={a.id}>
            <TuiAgentIcon agent={a.id} size={14} />
            {a.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** The mode every new thread starts in, mapped to each agent's own modes. */
function DefaultPermissionSelect() {
  const value = useSetting('defaultPermissionMode')
  return (
    <Select value={value} onValueChange={(v) => setSetting('defaultPermissionMode', PERMISSION_MODES.find((m) => m === v) ?? 'auto')}>
      <SelectTrigger className="h-8 w-48" aria-label={t('Default permissions')} data-default-permission-mode>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PERMISSION_MODES.map((mode) => (
          <SelectItem key={mode} value={mode}>
            {permissionModeLabel(mode)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function AgentDefaultsPane() {
  const hosts = useStore((s) => s.hosts)
  return (
    <div className="space-y-8" data-agent-defaults>
      <div className="divide-y divide-border/40 not-has-[[data-setting-row]]:hidden">
        <SettingsRow label={t('Default agent')} keywords={['agent', 'new thread', 'worktree']} control={<DefaultAgentSelect />} />
        <SettingsRow label={t('Default permissions')} keywords={['permission', 'auto', 'approval', 'mode']} control={<DefaultPermissionSelect />} />
      </div>
      <div className="divide-y divide-border/40 not-has-[[data-setting-row]]:hidden">
        {sortedHosts(hosts).map((host) => (
          <ThreadTitleRow key={host.id} host={host} />
        ))}
      </div>
    </div>
  )
}

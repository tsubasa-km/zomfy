import { toast } from 'sonner'
import type { ThreadTitleSummarizer } from '@zomfy/protocol'
import type { HostEntry } from '@/session-store'
import { updateHostSettings, useHostSettings } from '@/stores/host-settings-store'
import { useClaudeCliStatus } from '@/stores/claude-cli-store'
import { useChatAgents } from '@/lib/chat-agents'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { SettingsRow, SettingsSegmentedControl } from './settings-form-controls'
import { t } from '@/i18n/i18n'

type Choice = 'off' | ThreadTitleSummarizer

/**
 * One host's summary titles (docs/specs/thread-title-summaries.md): off, or the one summarizer that
 * titles every agent's threads there. A summarizer whose CLI the host lacks is greyed.
 */
export function ThreadTitleRow({ host }: { host: HostEntry }) {
  const settings = useHostSettings(host.id)
  const claude = useClaudeCliStatus(host.id)
  const codex = useChatAgents(host.id).agents.find((agent) => agent.id === 'codex')
  const claudeFound = claude ? Boolean(claude.path) : true
  const codexFound = codex ? codex.status !== 'missing' : true
  const label = t('Summarize thread titles · {host}', { host: host.label })
  if (!settings) {
    return (
      <SettingsRow
        label={label}
        keywords={['title', 'summary', 'thread', 'haiku', 'codex']}
        control={<span className="text-xs text-muted-foreground">{host.connection.kind === 'connected' ? t('Loading…') : t('Host offline')}</span>}
      />
    )
  }
  // A setting saved before a summarizer could be named names none: show the one the daemon picks (Claude when found).
  const value: Choice = settings.summarizeThreadTitles !== true
    ? 'off'
    : settings.threadTitleSummarizer ?? (claudeFound ? 'claude' : 'codex')
  const choose = (choice: Choice) => {
    const patch = choice === 'off'
      ? { summarizeThreadTitles: false }
      : { summarizeThreadTitles: true, threadTitleSummarizer: choice }
    void updateHostSettings(host.id, patch).catch(() => toast.error(t("Couldn't save the setting")))
  }
  return (
    <SettingsRow
      label={label}
      keywords={['title', 'summary', 'thread', 'haiku', 'codex', 'claude']}
      control={
        <span data-thread-title-summarizer={host.id}>
          <SettingsSegmentedControl<Choice>
            size="sm"
            ariaLabel={label}
            value={value}
            onChange={choose}
            options={[
              { value: 'off', label: t('Off') },
              { value: 'claude', disabled: !claudeFound, label: <SummarizerLabel agent="claude" name="Claude Haiku" /> },
              { value: 'codex', disabled: !codexFound, label: <SummarizerLabel agent="codex" name="Codex" /> }
            ]}
          />
        </span>
      }
    />
  )
}

function SummarizerLabel({ agent, name }: { agent: ThreadTitleSummarizer; name: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <TuiAgentIcon agent={agent} size={12} />
      {name}
    </span>
  )
}

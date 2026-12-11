import { useState, type ReactNode } from 'react'
import { ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react'
import { HARNESS_METHODS, type ChatAgentId, type ChatAgentInfo, type ChatAgentLaunchPatch } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostEntry } from '@/session-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { loadChatAgents, setChatAgents, useChatAgents } from '@/lib/chat-agents'
import { cn } from '@/lib/utils'
import { useSaveState } from '@/lib/use-save-state'
import { claudeCliWarning, loadClaudeCliStatus, updateClaudeCliOn, useClaudeCliStatus, useClaudeCliUpdating } from '@/stores/claude-cli-store'
import { SettingsRow, SettingsSwitchRow, TextField } from './settings-form-controls'
import { SearchableSetting } from './SettingsSection'
import { t } from '@/i18n/i18n'

// Orca's HostAgentLaunchSettings and HostAgentEnvironmentEditor: one agent's section on one host, in
// the layout every agent shares (docs/specs/per-agent-settings.md): who it is and what the host
// lacks, then its command and environment, then its own settings. Environment values are write-only:
// the daemon reports names, never values. An account is the agent's account-folder variable
// (CODEX_HOME, CLAUDE_CONFIG_DIR…) set here.

async function setLaunch(host: HostEntry, agent: ChatAgentId, patch: ChatAgentLaunchPatch): Promise<void> {
  setChatAgents(host.id, await harnessRequest(HARNESS_METHODS.chatAgentSetLaunch, { agent, ...patch }, host.id))
}

/** What an empty Command runs. */
function defaultCommand(agent: ChatAgentInfo): string {
  if (agent.id === 'claude') return 'claude'
  if (agent.codexConnection === 'app-server') return 'codex'
  if (agent.id === 'codex') return 'codex-acp'
  return agent.status === 'ready' && !agent.command && agent.detail ? agent.detail : agent.id
}

export function ChatAgentLaunchSettings({ host, agent }: { host: HostEntry; agent: ChatAgentInfo }) {
  const state = useChatAgents(host.id)
  const [error, setError] = useState<string | null>(null)
  const [savingConnection, setSavingConnection] = useState(false)
  const [savingChrome, setSavingChrome] = useState(false)
  const [savingModel, setSavingModel] = useState(false)
  const run = (patch: ChatAgentLaunchPatch) =>
    setLaunch(host, agent.id, patch).then(
      () => {
        setError(null)
        return true
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : String(e))
        return false
      }
    )
  const direct = agent.codexConnection === 'app-server'
  // Command Code starts on its own effective default until the person stores a choice here.
  const commandCodeDefaultValue =
    agent.id === 'command-code' ? (agent.defaultModel ?? agent.catalogDefaultModel ?? agent.models?.[0]?.id ?? '') : ''
  return (
    <div className="space-y-1" data-chat-agent-settings={host.id} data-chat-agent={agent.id}>
      <SearchableSetting entry={{ title: agent.label, keywords: [agent.id, 'agent', 'install', 'version', 'update'] }}>
        <div className="flex items-center gap-2 py-1.5" data-chat-agent-status={agent.status}>
          <span className={cn('inline-flex', agent.status !== 'ready' && agent.status !== 'needs-consent' && 'opacity-50')}>
            <TuiAgentIcon agent={agent.id} size={18} />
          </span>
          <span className="text-base font-medium">{agent.label}</span>
          <span className="flex-1" />
          {agent.id === 'claude' ? <ClaudeVersion host={host} /> : <AgentVersion agent={agent} />}
          <InstallLink agent={agent} />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={state.kind === 'loading'}
            onClick={() => void loadChatAgents(host.id, true)}
            aria-label={t('Reload')}
            title={t('Reload')}
          >
            <RefreshCw className={cn('size-3', state.kind === 'loading' && 'animate-spin')} />
          </Button>
        </div>
      </SearchableSetting>
      {state.kind === 'failed' && state.agents.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">{t('Can’t reach this host to list its agents: {reason}', { reason: state.reason })}</p>
      ) : null}
      {agent.detail && agent.status !== 'ready' && agent.status !== 'needs-consent' ? (
        <p className="font-mono text-xs break-all text-status-warning">{agent.detail}</p>
      ) : null}
    <div className="divide-y divide-border/40 pb-3">
      <TextField
        key={direct ? 'direct' : 'command'}
        label={t('Command')}
        keywords={[agent.id, 'command', 'path', 'executable', 'cli', 'acp']}
        value={(direct ? agent.appServerCommand : agent.command) ?? ''}
        placeholder={defaultCommand(agent)}
        className="w-72 font-mono text-xs"
        onChange={(value) =>
          void run(direct ? { appServerCommand: value || null } : { command: value || null }).then((ok) => {
            if (ok && agent.id === 'claude') void loadClaudeCliStatus(host.id)
          })
        }
      />
      {agent.id === 'command-code' ? (
        <>
          <InstallHint>
            {t(
              'Sign in once in a terminal on this host — `cmdc login` on native Windows, `cmd login` elsewhere — or set COMMAND_CODE_API_KEY below. Until then its chats report not signed in.'
            )}
          </InstallHint>
          <InstallHint>
            {t(
              'Optional: `cmdc mods enable todos -g` (`cmd` outside Windows) turns on its todos mod, so its plan reaches Zomfy over ACP. Zomfy does not change this for you.'
            )}
          </InstallHint>
        </>
      ) : null}
      <EnvironmentEditor agent={agent} onChange={(env) => run({ env })} />
    </div>
    <div className="space-y-2 pb-3">
      {agent.codexConnection !== undefined ? (
        <SettingsRow
          label={t('Codex connection')}
          keywords={['Codex', 'ACP', 'App Server', 'Direct', 'connection']}
          control={(
            <Select
              value={agent.codexConnection}
              disabled={savingConnection}
              onValueChange={(value) => {
                if (value !== 'acp' && value !== 'app-server') return
                setSavingConnection(true)
                void run({ codexConnection: value }).finally(() => setSavingConnection(false))
              }}
            >
              <SelectTrigger className="h-8 w-48" aria-label={t('Codex connection')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="acp">ACP</SelectItem>
                <SelectItem value="app-server">{t('Direct (App Server)')}</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      ) : null}
      {agent.claudeChrome !== undefined ? (
        <SettingsSwitchRow
          label={t('Claude in Chrome')}
          keywords={['Chrome', 'browser', 'Claude in Chrome', 'extension', '--chrome']}
          checked={agent.claudeChrome}
          disabled={savingChrome}
          onChange={(claudeChrome) => {
            setSavingChrome(true)
            void run({ claudeChrome }).finally(() => setSavingChrome(false))
          }}
        />
      ) : null}
      {agent.id === 'command-code' && agent.models?.length ? (
        <SettingsRow
          label={t('Default model')}
          keywords={['model', 'default', agent.id]}
          control={(
            <Select
              value={commandCodeDefaultValue}
              disabled={savingModel}
              onValueChange={(value) => {
                setSavingModel(true)
                void run({ defaultModel: value }).finally(() => setSavingModel(false))
              }}
            >
              <SelectTrigger className="h-8 w-72" aria-label={t('Default model')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {agent.models.map((model) => (
                  <SelectItem key={model.id} value={model.id}>{model.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      ) : null}
      {agent.consent !== undefined ? <ConsentSection agent={agent} onChange={async (consent) => void (await run({ consent }))} /> : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
    </div>
  )
}

/** Claude's CLI version against the one Zomfy is built for, and `claude update`. */
function ClaudeVersion({ host }: { host: HostEntry }) {
  const status = useClaudeCliStatus(host.id)
  const busy = useClaudeCliUpdating(host.id)
  if (!status?.path) return null
  return (
    <>
      <span
        className={cn('font-mono text-xs', status.outdated ? 'text-amber-500' : 'text-muted-foreground')}
        title={status.outdated ? claudeCliWarning(status) : undefined}
        data-agent-version={status.version ?? ''}
      >
        {status.version ?? '—'}
      </span>
      <Button size="xs" variant="outline" disabled={busy} onClick={() => void updateClaudeCliOn(host.id)} data-claude-update>
        {busy ? t('Updating…') : t('Update')}
      </Button>
    </>
  )
}

/** Another agent's version, known only when the host's update check found a newer one. */
function AgentVersion({ agent }: { agent: ChatAgentInfo }) {
  if (!agent.update) return null
  return (
    <span className="font-mono text-xs text-amber-500" title={agent.update.packageName} data-chat-agent-update={agent.update.latest}>
      {agent.update.installed} → {agent.update.latest}
    </span>
  )
}

/** The vendor's page for what this host lacks: the agent, its adapter, or a newer release. */
function InstallHint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>
}

function InstallLink({ agent }: { agent: ChatAgentInfo }) {
  if (((agent.status === 'ready' || agent.status === 'needs-consent') && !agent.update) || !agent.installUrl) return null
  const url = agent.installUrl
  const label =
    agent.status === 'needs-adapter'
      ? t('Get the adapter')
      : agent.status === 'unsupported' || agent.update
        ? t('How to update')
        : t('Install guide')
  return (
    <Button type="button" size="xs" variant="outline" onClick={() => window.open(url, '_blank', 'noopener')} data-chat-agent-install-link={agent.id}>
      <ExternalLink className="size-3" />
      {label}
    </Button>
  )
}

const ANTIGRAVITY_FAQ_URL = 'https://antigravity.google/docs/faq'

/**
 * A guarded agent (GUARDED_CHAT_AGENTS): off until the person turns it on, having read why. On, it
 * still runs only in threads they start; automations, workflows, side chats and agent switches refuse it.
 */
function ConsentSection({ agent, onChange }: { agent: ChatAgentInfo; onChange: (consent: boolean) => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  return (
    <div className="space-y-2 rounded-md border border-status-warning/40 bg-status-warning/5 p-3 text-xs" data-chat-agent-consent={agent.consent ? 'on' : 'off'}>
      <p className="flex items-start gap-2 font-medium">
        <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-status-warning" />
        {t('Google forbids using {agent} from other apps on consumer plans, and suspends accounts that do.', { agent: agent.label })}
      </p>
      <p className="text-muted-foreground">
        {t(
          'Zomfy starts it only in threads you start yourself, never from automations, workflows, side chats or by switching a thread’s agent. Even so, Google may treat any use from Zomfy as a breach. With a Google AI Studio or Gemini Enterprise API key, use Gemini CLI instead.'
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={() => window.open(ANTIGRAVITY_FAQ_URL, '_blank', 'noopener')}>
          <ExternalLink className="size-3" />
          {t('Read Google’s FAQ')}
        </Button>
        <span className="flex-1" />
        {agent.consent ? (
          <Button type="button" variant="outline" size="xs" onClick={() => void onChange(false)} data-chat-agent-consent-off>
            {t('Turn off')}
          </Button>
        ) : asking ? (
          <>
            <Button type="button" variant="ghost" size="xs" onClick={() => setAsking(false)}>
              {t('Cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="xs"
              onClick={() => void onChange(true).then(() => setAsking(false))}
              data-chat-agent-consent-confirm
            >
              {t('I accept the risk, turn it on')}
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" size="xs" onClick={() => setAsking(true)} data-chat-agent-consent-on>
            {t('Turn on…')}
          </Button>
        )}
      </div>
    </div>
  )
}

function EnvironmentEditor({
  agent,
  onChange
}: {
  agent: ChatAgentInfo
  onChange: (env: { name: string; value: string | null }) => Promise<boolean>
}) {
  const [newName, setNewName] = useState('')
  return (
    <SettingsRow
      label={t('Environment')}
      keywords={[agent.id, 'environment', 'account', 'profile', ...(agent.accountVariable ? [agent.accountVariable] : [])]}
      alignTop
      control={
        <div className="w-72 space-y-2">
          {agent.envNames.map((name) => (
            <EnvironmentValueRow key={name} name={name} saved onSave={(value) => onChange({ name, value })} />
          ))}
          <Input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            aria-label={t('New {agent} environment variable name', { agent: agent.label })}
            placeholder={agent.accountVariable && !agent.envNames.includes(agent.accountVariable) ? agent.accountVariable : t('Variable name')}
            spellCheck={false}
            className="h-7 font-mono text-xs"
          />
          {newName.trim() ? (
            <EnvironmentValueRow
              key={newName.trim()}
              name={newName.trim()}
              saved={false}
              onSave={async (value) => {
                if (!(await onChange({ name: newName.trim(), value }))) return false
                setNewName('')
                return true
              }}
            />
          ) : null}
        </div>
      }
    />
  )
}

function EnvironmentValueRow({
  name,
  saved,
  onSave
}: {
  name: string
  saved: boolean
  onSave: (value: string | null) => Promise<boolean>
}) {
  const [value, setValue] = useState('')
  const [removing, setRemoving] = useState(false)
  // The value is secret and never read back: anything typed is unsaved, and only then is Save offered.
  const { dirty, saving, justSaved, save } = useSaveState('', value, async () => {
    // A failed save keeps what was typed; the row's error says why.
    if (!(await onSave(value))) return false
    setValue('')
  })
  const pending = saving || removing
  const remove = () => {
    setRemoving(true)
    void onSave(null).finally(() => {
      setRemoving(false)
      setValue('')
    })
  }
  return (
    <div className="space-y-1" data-env-name={name}>
      <span className="font-mono text-xs text-muted-foreground">{name}</span>
      <div className="flex items-center gap-2">
        <Input
          type="password"
          autoComplete="off"
          value={value}
          readOnly={pending}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && dirty && !pending) void save()
          }}
          aria-label={t('Value for {name}', { name })}
          placeholder={saved ? t('Saved value · enter to replace') : t('Value')}
          spellCheck={false}
          className="h-7 text-xs"
        />
        {dirty || saving ? (
          <Button type="button" size="xs" disabled={pending} onClick={() => void save()} data-env-save>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        ) : justSaved ? (
          <span className="text-xs text-muted-foreground" data-env-saved>
            {t('Saved')}
          </span>
        ) : null}
        {saved ? (
          <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={remove}>
            {t('Remove')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

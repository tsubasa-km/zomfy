import { Ellipsis, ShieldAlert } from 'lucide-react'
import type { ChatAgentId, ChatAgentInfo } from '@zomfy/protocol'
import { useStore, type HostEntry } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { setSetting, useSetting } from '@/stores/settings-store'
import { useClaudeCliStatus } from '@/stores/claude-cli-store'
import { useChatAgents } from '@/lib/chat-agents'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { sortedHosts } from './HostsPane'
import { t } from '@/i18n/i18n'

// Settings that belong to one host and one agent (docs/specs/settings-host-agent-scope.md,
// per-agent-settings.md): the pair is picked at the top of the page and remembered for every such
// page. The agents are chips in the catalog's order, each its state on it; the ones the host lacks
// wait behind one chip at the end.

export interface HostAgentPick {
  host: HostEntry | null
  agent: ChatAgentInfo | null
  /** Every chat agent the host knows, installed or not. */
  agents: ChatAgentInfo[]
  hosts: HostEntry[]
}

/**
 * The remembered pair, or the first connected host and its first ready agent while the remembered
 * one is not there; falling back does not overwrite what was remembered. `shown` (a settings search
 * hit on one agent's own setting) is picked over the remembered agent, without remembering it.
 */
export function useHostAgentPick(shown?: ChatAgentId | null): HostAgentPick {
  const allHosts = useStore((s) => s.hosts)
  const savedHost = useSetting('settingsHost')
  const savedAgent = useSetting('settingsAgent')
  const hosts = sortedHosts(allHosts).filter((h) => h.connection.kind === 'connected')
  const host = hosts.find((h) => h.id === savedHost) ?? hosts[0] ?? null
  const { agents } = useChatAgents(host?.id ?? LOCAL_HOST)
  const agent =
    agents.find((a) => a.id === shown) ?? agents.find((a) => a.id === savedAgent) ?? agents.find((a) => a.status === 'ready') ?? agents[0] ?? null
  return { host, agent, agents: host ? agents : [], hosts }
}

/** Not there to run: greyed, and kept behind the last chip unless picked. */
function absent(agent: ChatAgentInfo): boolean {
  return agent.status === 'missing'
}

export function HostAgentPicker({ pick }: { pick: HostAgentPick }) {
  const { host, agent, agents, hosts } = pick
  const claude = useClaudeCliStatus(host?.id ?? LOCAL_HOST)
  const chips = agents.filter((a) => !absent(a) || a.id === agent?.id)
  const behind = agents.filter((a) => absent(a) && a.id !== agent?.id)
  const outdated = (a: ChatAgentInfo) => !!a.update || (a.id === 'claude' && !!claude?.outdated)
  return (
    <div className="flex flex-wrap items-center gap-2" data-host-agent-picker>
      <Select value={host?.id ?? ''} onValueChange={(id) => setSetting('settingsHost', id)}>
        <SelectTrigger className="h-8 w-44" aria-label={t('Host')} data-settings-host>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {hosts.map((h) => (
            <SelectItem key={h.id} value={h.id}>
              {h.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div role="radiogroup" aria-label={t('Agent')} className="flex flex-wrap items-center gap-1.5" data-settings-agent>
        {chips.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={a.id === agent?.id}
            title={a.status === 'ready' ? undefined : (a.detail ?? undefined)}
            onClick={() => setSetting('settingsAgent', a.id)}
            className={cn(
              'relative inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors',
              a.id === agent?.id
                ? 'border-primary bg-primary/15 font-medium text-foreground'
                : 'border-border/60 text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              a.status !== 'ready' && a.status !== 'needs-consent' && 'opacity-50'
            )}
            data-settings-agent-option={a.id}
            data-agent-status={a.status}
          >
            <TuiAgentIcon agent={a.id} size={14} />
            {a.label}
            {a.status === 'needs-consent' ? <ShieldAlert className="size-3.5 text-status-warning" aria-label={t('Off')} /> : null}
            {outdated(a) ? (
              <span
                className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-amber-500 ring-2 ring-background"
                aria-label={t('Update available')}
                data-agent-update-mark
              />
            ) : null}
          </button>
        ))}
        {behind.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t('Agents not installed')}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-border/60 px-2.5 text-xs text-muted-foreground hover:bg-accent/60"
                data-settings-agents-behind={behind.length}
              >
                <Ellipsis className="size-3.5" />
                {behind.length}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {behind.map((a) => (
                <DropdownMenuItem
                  key={a.id}
                  onSelect={() => setSetting('settingsAgent', a.id)}
                  title={a.detail ?? undefined}
                  className="opacity-60"
                  data-settings-agent-option={a.id}
                >
                  <TuiAgentIcon agent={a.id} size={14} />
                  {a.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  )
}

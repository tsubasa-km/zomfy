import { RefreshCw, Unplug } from 'lucide-react'
import { connectHost, disconnectHost } from '@/daemon-connection'
import { useStore, type HostEntry } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { SshHostPicker } from '@/components/ssh/SshHostPicker'
import { HostIdConflict } from '@/features/host-identity'
import { duplicateHosts } from '@/daemon/host-ids'
import { ProjectsFolderRow } from './ProjectsFolderSettings'
import { DefaultShellRow } from './TerminalPane'
import { WorktreeCleanupRows } from './WorktreeCleanupSettings'
import { SettingsRow, SettingsSubsectionHeader } from './settings-form-controls'
import { t } from '@/i18n/i18n'

/** Connection dot colours follow Orca's SshStatusSegment; an unverifiable daemon is not shown as dead. */
export function hostDotClass(host: Pick<HostEntry, 'connection'>): string {
  switch (host.connection.kind) {
    case 'connected':
      return 'bg-status-success'
    case 'connecting':
      return 'bg-status-warning'
    case 'offline':
      return host.connection.daemon === 'unverifiable'
        ? 'bg-muted-foreground'
        : host.connection.daemon === 'live'
          ? 'bg-status-warning'
          : 'bg-destructive'
  }
}

export function hostConnectionLabel(host: Pick<HostEntry, 'connection'>): string {
  const c = host.connection
  switch (c.kind) {
    case 'connected':
      return t('Connected')
    case 'connecting':
      return t('Connecting…')
    case 'offline':
      switch (c.daemon) {
        case 'unverifiable':
          return t('Unreachable, daemon state unverifiable: {reason}', { reason: c.reason })
        case 'live':
          return t('Daemon live but not reachable from here: {reason}', { reason: c.reason })
        case 'exited':
          return t('Daemon exited: {reason}', { reason: c.reason })
        default:
          return t('Offline: {reason}', { reason: c.reason })
      }
  }
}

export function sortedHosts(hosts: Record<string, HostEntry>): HostEntry[] {
  return Object.values(hosts).sort((a, b) =>
    a.id === LOCAL_HOST ? -1 : b.id === LOCAL_HOST ? 1 : a.label.localeCompare(b.label)
  )
}

function HostCard({ host, sameIdAs }: { host: HostEntry; /** Another connected host reporting this one's id. */ sameIdAs: HostEntry | null }) {
  const platform = host.harness?.host.platform
  return (
    <div className="space-y-1 rounded-lg border border-border/60 bg-background/40 px-4 py-3" data-host-card={host.id}>
      <SettingsSubsectionHeader
        title={
          <span className="inline-flex items-center gap-2">
            <span className={cn('inline-block size-2 rounded-full', hostDotClass(host))} />
            {host.label}
            {platform ? <span className="text-xs font-normal text-muted-foreground">{platform}</span> : null}
          </span>
        }
        description={hostConnectionLabel(host)}
        action={
          <span className="inline-flex gap-1.5">
            {host.connection.kind === 'offline' ? (
              <Button variant="outline" size="xs" onClick={() => void connectHost(host.id)}>
                <RefreshCw />
                {t('Reconnect')}
              </Button>
            ) : null}
            {host.id !== LOCAL_HOST ? (
              <Button variant="outline" size="xs" onClick={() => disconnectHost(host.id)}>
                <Unplug />
                {t('Disconnect')}
              </Button>
            ) : null}
          </span>
        }
      />
      {host.notice ? <p className="text-xs text-muted-foreground">{host.notice}</p> : null}
      {sameIdAs ? <HostIdConflict address={host.id} sameAs={sameIdAs.label} /> : null}
      <div className="divide-y divide-border/40">
        <SettingsRow
          label={t('Connection')}
          keywords={['daemon', 'wsl', 'remote', 'connected', 'offline']}
          control={
            <span className="text-xs text-muted-foreground">
              {host.connection.kind === 'connected' ? host.connection.url : t(host.connection.kind)}
            </span>
          }
        />
        {host.connection.kind === 'connected' ? <ProjectsFolderRow hostId={host.id} /> : null}
        {host.connection.kind === 'connected' ? <DefaultShellRow hostId={host.id} /> : null}
        {host.connection.kind === 'connected' ? <WorktreeCleanupRows hostId={host.id} /> : null}
      </div>
    </div>
  )
}

export function HostsPane() {
  const hosts = useStore((s) => s.hosts)
  const list = sortedHosts(hosts)
  const duplicates = duplicateHosts(list)
  return (
    <div className="space-y-3">
      {list.length === 0 ? <p className="text-sm text-muted-foreground">{t('No hosts yet.')}</p> : null}
      {list.map((host) => (
        <HostCard key={host.id} host={host} sameIdAs={hosts[duplicates.get(host.id) ?? ''] ?? null} />
      ))}
      <div className="space-y-2 rounded-lg border border-border/60 bg-background/40 px-4 py-3" data-ssh-connect>
        <SettingsSubsectionHeader title={t('Connect SSH host')} description={t('Runs a daemon on the host and reaches it through an SSH tunnel.')} />
        <SshHostPicker />
      </div>
    </div>
  )
}

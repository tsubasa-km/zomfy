import { useStore } from '@/session-store'
import { ComputerUseHostControl } from '@/features/computer-use'
import { SettingsRow } from './settings-form-controls'
import { sortedHosts } from './HostsPane'

// Settings › Computer use (docs/specs/computer-use.md): one row per host, its Cua Driver and the switch
// that allows agents to use the computer there. Projects and chats turn it on within what a host allows.

export function ComputerUsePane() {
  const hosts = useStore((s) => s.hosts)
  return (
    <div className="divide-y divide-border/40" data-computer-use-pane>
      {sortedHosts(hosts).map((host) => (
        <SettingsRow
          key={host.id}
          label={host.label}
          keywords={['computer use', 'Cua Driver', 'window', 'desktop', 'mouse', 'keyboard']}
          control={<ComputerUseHostControl hostId={host.id} label={host.label} />}
        />
      ))}
    </div>
  )
}

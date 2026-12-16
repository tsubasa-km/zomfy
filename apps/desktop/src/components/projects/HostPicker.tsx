import { ChevronsUpDown } from 'lucide-react'
import type { HostEntry } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { HostIcon } from '@/components/terminal/ShellIcon'
import { shortHostNames } from '@/components/sidebar/project-entries'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The host a new thread runs on, beside the project picker on the New thread screen, always shown
// (docs/specs/projects-across-hosts.md). With a project picked, each host shows by a filled or a
// hollow dot whether the project is set up there.

export function HostPicker({
  hosts,
  value,
  setUpOn,
  onChange
}: {
  /** The connected hosts, in the order to list them. */
  hosts: HostEntry[]
  value: HostAddress
  /** The hosts the picked project is set up on; null with no project. */
  setUpOn: ReadonlySet<string> | null
  onChange: (hostId: HostAddress) => void
}) {
  const names = shortHostNames(hosts)
  const current = hosts.find((h) => h.id === value)
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t('Host')}
          title={current?.label ?? value}
          data-host-picker={value}
          className="inline-flex h-7 max-w-48 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <HostIcon hostId={value} platform={current?.harness?.host.platform} className="size-3.5 text-muted-foreground" />
          <span className="min-w-0 truncate">{names[value] ?? current?.label ?? value}</span>
          <ChevronsUpDown className="size-3 shrink-0 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48" data-host-picker-list>
        {hosts.map((host) => {
          const ready = setUpOn ? setUpOn.has(host.id) : null
          return (
            <DropdownMenuItem
              key={host.id}
              data-host-option={host.id}
              data-host-set-up={ready === null ? undefined : String(ready)}
              title={ready === false ? t('Not set up on {host}', { host: host.label }) : host.label}
              onSelect={() => onChange(host.id)}
              className={cn('text-xs', host.id === value && 'bg-accent/60')}
            >
              <HostIcon hostId={host.id} platform={host.harness?.host.platform} className="size-3.5" />
              <span className="min-w-0 flex-1 truncate">{host.label}</span>
              {ready === null ? null : (
                <span
                  aria-hidden
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    ready ? 'bg-emerald-500' : 'border border-dashed border-muted-foreground/70'
                  )}
                />
              )}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

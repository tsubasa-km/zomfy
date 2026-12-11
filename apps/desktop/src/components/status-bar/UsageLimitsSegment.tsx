import { chatAgentLabel } from '@zomfy/protocol'
import { findFolder, useStore } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { requestDrawer } from '@/stores/drawer-request-store'
import { useUsageLimits } from '@/stores/usage-limits-store'
import { busiestWindow, usageTone } from '@/components/right-sidebar/session-panel/usage-windows'
import { Segment } from '@/components/status-bar/status-bar-segments'
import { registerStatusBarItem } from '@/components/status-bar/status-bar-registry'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { cn } from '@/lib/utils'
import { resetLabel, windowLabel } from '@/components/right-sidebar/session-panel/UsageLimitsSection'
import { t } from '@/i18n/i18n'
import { useFrontTab } from '@/lib/front-tab'

// The status bar's usage meter: the front workspace's host's 5-hour and weekly use at a glance, one
// group per account, each led by its agent's icon and coloured by its own use only; the tooltip has
// every window, a click opens the Session panel.

const percent = (value: number | null | undefined) => (value === null || value === undefined ? '—' : `${Math.round(value)}%`)

function UsageLimitsSegment() {
  const front = useFrontTab().folderId
  const folderId = useStore((s) => (s.dashboardOpen ? null : front))
  useStore((s) => s.hosts)
  const hostId = (folderId ? findFolder(folderId)?.hostId : null) ?? LOCAL_HOST
  const { providers } = useUsageLimits(hostId)
  const shown = providers.filter((p) => p.status === 'ok' && p.windows.length > 0)
  if (!busiestWindow(shown)) return null
  return (
    <Segment
      label={t('Usage limits')}
      tooltip={
        <div className="space-y-0.5">
          {shown.flatMap((provider) =>
            provider.windows.map((window) => (
              <div key={`${provider.provider}:${window.id}:${window.label ?? ''}`}>
                {chatAgentLabel(provider.provider)} · {windowLabel(window)}: {percent(window.usedPercent)}
                {window.resetsAt !== null ? ` · ${resetLabel(window.resetsAt)}` : ''}
              </div>
            ))
          )}
        </div>
      }
      onClick={() => folderId && requestDrawer(folderId, 'panel:agent', 'show')}
      className="gap-2.5"
    >
      {shown.map((provider) => {
        const session = provider.windows.find((w) => w.id === 'session')
        const weekly = provider.windows.find((w) => w.id === 'weekly')
        const tone = usageTone(provider)
        return (
          <span
            key={provider.provider}
            className={cn('inline-flex items-center gap-1', tone === 'limit' ? 'text-destructive' : tone === 'near' && 'text-status-warning')}
            data-status-usage-provider={provider.provider}
            data-status-usage-tone={tone ?? undefined}
          >
            <TuiAgentIcon agent={provider.provider} size={12} />
            <span className="tabular-nums" data-status-usage-limits>
              {session || weekly
                ? `${t('5h')} ${percent(session?.usedPercent)} · ${t('Week')} ${percent(weekly?.usedPercent)}`
                : percent(busiestWindow([provider])?.window.usedPercent)}
            </span>
          </span>
        )
      })}
    </Segment>
  )
}

registerStatusBarItem({ id: 'usage-limits', label: t('Usage limits'), side: 'right', order: 60, render: () => <UsageLimitsSegment /> })

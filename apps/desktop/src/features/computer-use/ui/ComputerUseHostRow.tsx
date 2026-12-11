import { Download, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { allowComputerUse, installCuaDriver, useComputerUseStatus } from '../model/host-status-store'

// One host in Settings › Computer use (docs/specs/computer-use.md, "Turning it on" and "Obtaining and
// pinning Cua Driver"): Cua Driver's version or Install, and the switch that allows computer use on
// the host. A host without a desktop the person sits at has its switch greyed, the reason in its tooltip.

export function ComputerUseHostControl({ hostId, label }: { hostId: string; label: string }) {
  const status = useComputerUseStatus(hostId)
  if (status === null) return <Loader2 className="size-4 animate-spin text-muted-foreground" />
  if (status === 'offline') return <span className="text-xs text-muted-foreground">{t('Host offline')}</span>
  const reason = status.unavailable === 'not-windows' ? t('Needs Windows') : status.unavailable === 'no-desktop' ? t('No desktop on this host') : null
  const usable = status.driver.state === 'installed' || status.driver.state === 'path'
  const allow = (allowed: boolean) => void allowComputerUse(hostId, allowed).catch(() => toast.error(t("Couldn't save the setting")))
  return (
    <span className="flex items-center gap-3" data-computer-use-host={hostId} data-driver={status.driver.state}>
      {status.install?.error && <span className="max-w-64 truncate text-xs text-destructive" title={status.install.error}>{status.install.error}</span>}
      {reason === null && (usable ? (
        <span className="font-mono text-xs text-muted-foreground" title={`Cua Driver ${status.driver.version ?? ''}`}>{status.driver.version}</span>
      ) : (
        <>
          {status.driver.state === 'path-other-version' && (
            <span className={cn('font-mono text-xs text-status-warning')} title={t('Cua Driver {version} on PATH is not used', { version: status.driver.version ?? '' })}>
              {status.driver.version}
            </span>
          )}
          <Button size="sm" variant="outline" disabled={status.install?.running} onClick={() => void installCuaDriver(hostId)} data-computer-use-install>
            {status.install?.running ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {t('Install Cua Driver {version}', { version: status.pinnedVersion })}
          </Button>
        </>
      ))}
      <span title={reason ?? undefined}>
        <Switch checked={status.allowed} disabled={reason !== null} onCheckedChange={allow} aria-label={t('Allow computer use on {host}', { host: label })} data-computer-use-allow />
      </span>
    </span>
  )
}

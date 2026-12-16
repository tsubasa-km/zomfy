import { useState } from 'react'
import { Fingerprint } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { HostAddress } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'
import { requestNewHostId } from '../api/host-identity'

// On a host's card in Settings › Hosts when it reports the same id as another connected host (a
// home copied to another machine; docs/specs/shared-host-identity.md, decision 6). New host id gives
// this one its own; the phones it forgets were paired with the other.

export function HostIdConflict({ address, sameAs }: { address: HostAddress; /** The other host's name. */ sameAs: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const renew = () => {
    setBusy(true)
    setError(null)
    requestNewHostId(address)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5" data-host-id-conflict={address}>
      <Fingerprint className="size-3.5 shrink-0 text-destructive" aria-hidden />
      <span className="min-w-0 flex-1 text-xs text-destructive">
        {error ?? t('Same host id as {host}', { host: sameAs })}
      </span>
      <Button variant="outline" size="xs" disabled={busy} onClick={renew} data-new-host-id>
        {t('New host id')}
      </Button>
    </div>
  )
}

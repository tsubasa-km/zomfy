import { useState } from 'react'
import type { Master, MasterNotice } from '@zomfy/protocol'
import { dismissMasterNotice } from '@/features/master'
import { Button } from '@/components/ui/button'
import { MasterAvatar } from './MasterAvatar'
import { t } from '@/i18n/i18n'

// Something the person should know about the Master (docs/specs/master/sources/webhooks.md): a
// webhook refusing calls in a burst, or at its run cap. Shown in Needs you until dismissed.

export function masterNoticeText(notice: MasterNotice): string {
  const hook = notice.hookId ?? '?'
  if (notice.condition === 'refusal_burst') return t('Webhook {hook} refused {n} calls in 10 minutes', { hook, n: notice.count ?? 0 })
  return t('Webhook {hook} reached its run cap', { hook })
}

export function MasterNoticeRow({ notice, master }: { notice: MasterNotice; master: Master | null }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex items-center gap-2 py-1.5 text-xs" data-master-notice={notice.id}>
      {master ? <MasterAvatar master={master} size={16} /> : null}
      <span className="min-w-0 flex-1">
        {masterNoticeText(notice)}
        {error ? <span className="block text-destructive">{error}</span> : null}
      </span>
      <Button
        size="xs"
        variant="outline"
        data-master-notice-dismiss
        onClick={() => {
          setError(null)
          void dismissMasterNotice(notice.id).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
        }}
      >
        {t('Dismiss')}
      </Button>
    </div>
  )
}

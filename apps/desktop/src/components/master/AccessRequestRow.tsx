import { useState } from 'react'
import type { AccessRequest, Master } from '@zomfy/protocol'
import { answerAccessRequest } from '@/features/master'
import { Button } from '@/components/ui/button'
import { MasterAvatar } from './MasterAvatar'
import { t } from '@/i18n/i18n'

// Someone on a source asks to use the Master (docs/specs/master/daemon.md#deliveries): Allow adds
// them to Who can ask; Decline drops the request. Shown in Needs you and in Settings → Master.

function run(task: Promise<unknown>, setError: (error: string | null) => void): void {
  setError(null)
  void task.catch((e) => setError(e instanceof Error ? e.message : String(e)))
}

export function AccessRequestRow({ request, master }: { request: AccessRequest; master: Master | null }) {
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex items-center gap-2 py-1.5 text-xs" data-access-request={request.id}>
      {master ? <MasterAvatar master={master} size={16} /> : null}
      <span className="min-w-0 flex-1">
        {t('{name} on {source} asks to use {master}', { name: request.requester.name, source: request.source, master: master?.name ?? t('Master') })}
        {request.message ? <span className="block truncate text-muted-foreground">“{request.message}”</span> : null}
        {error ? <span className="block text-destructive">{error}</span> : null}
      </span>
      <Button size="xs" data-access-allow onClick={() => run(answerAccessRequest(request.id, true), setError)}>
        {t('Allow')}
      </Button>
      <Button size="xs" variant="outline" data-access-decline onClick={() => run(answerAccessRequest(request.id, false), setError)}>
        {t('Decline')}
      </Button>
    </div>
  )
}

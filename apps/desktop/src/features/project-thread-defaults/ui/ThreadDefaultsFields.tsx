import { useId } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import type { ThreadModelOptions } from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { t } from '@/i18n/i18n'
import { effortName } from '@/lib/chat-effort-label'
import { unavailableThreadOptions } from '../model/thread-defaults'
import type { ThreadCatalogState } from '../model/use-project-thread-catalog'

const DEFAULT = 'agent-default'
const encode = (value: string | null) => value === null ? DEFAULT : `value:${value}`
const decode = (value: string) => value === DEFAULT ? null : value.slice(6)

function OptionField({ label, value, choices, onChange, invalid, disabled }: {
  label: string
  value: string | null
  choices: { value: string; name: string }[]
  onChange: (value: string | null) => void
  invalid: boolean
  disabled?: boolean
}) {
  const id = useId()
  const missing = value !== null && !choices.some((entry) => entry.value === value)
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</Label>
      <Select value={encode(value)} onValueChange={(next) => onChange(decode(next))} disabled={disabled}>
        <SelectTrigger id={id} size="sm" className="w-full" aria-invalid={invalid || undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          <SelectItem value={DEFAULT}>{t('Agent default')}</SelectItem>
          {missing && <SelectItem value={encode(value)} disabled>{value}</SelectItem>}
          {choices.map((choice) => <SelectItem key={choice.value} value={encode(choice.value)}>{choice.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

export function ThreadDefaultsFields({ catalog, options, onChange }: {
  catalog: ThreadCatalogState
  options: ThreadModelOptions
  onChange: (value: ThreadModelOptions) => void
}) {
  const ready = catalog.status === 'ready' && catalog.value
  const invalid = ready ? unavailableThreadOptions(options, ready) : { model: false, effort: false, fastMode: false }
  const efforts = ready ? ready.efforts.map((entry) => ({ ...entry, name: effortName(entry.value, entry.name) })) : []
  const fastModes = catalog.value?.fastModes ?? []
  return (
    <div className="space-y-2" data-thread-defaults-fields>
      <div className="grid grid-cols-2 gap-3">
        <OptionField label={t('Model')} value={options.model} choices={catalog.value?.models ?? []} invalid={invalid.model}
          onChange={(model) => onChange({ ...options, model, effort: null })} />
        <OptionField label={t('Effort')} value={options.effort} choices={efforts} invalid={invalid.effort}
          disabled={!options.effort && efforts.length === 0} onChange={(effort) => onChange({ ...options, effort })} />
      </div>
      {fastModes.length > 0 ? (
        <OptionField label={t('Fast mode')} value={options.fastMode ?? null} choices={fastModes} invalid={invalid.fastMode}
          onChange={(fastMode) => onChange({ ...options, fastMode })} />
      ) : null}
      {catalog.status === 'loading' ? (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3 animate-spin" aria-hidden />{t('Loading models…')}
        </div>
      ) : catalog.status === 'error' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" role="status">
          {t('Could not load models for this agent.')}
          <Button type="button" size="xs" variant="outline" onClick={catalog.retry}>{t('Retry')}</Button>
        </div>
      ) : invalid.model || invalid.effort || invalid.fastMode ? (
        <div className="flex items-center gap-1.5 text-xs text-destructive" role="status">
          <AlertCircle className="size-3 shrink-0" aria-hidden />{t('This choice is unavailable. Pick another or use the agent default.')}
        </div>
      ) : null}
    </div>
  )
}

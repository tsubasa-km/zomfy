import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import type { MasterSource } from '@zomfy/protocol'
import { relayAction } from '@/features/master'
import { foundMembers } from '@/lib/master-automation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/i18n'

/** Finds people in a source through the relay (`find`), to add one as a member asker. */
export function MemberSearch({ source, onAdd }: { source: MasterSource; onAdd: (member: { id: string; name: string }) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<{ id: string; name: string; handle?: string }[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const search = () => {
    const q = text.trim()
    if (!q || busy) return
    setBusy(true)
    setError(null)
    relayAction('find', { source, text: q })
      .then((result) => setFound(foundMembers(result)))
      .catch((e: unknown) => {
        setFound(null)
        setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => setBusy(false))
  }
  return (
    <div className="space-y-1" data-master-member-search={source}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <Input value={text} placeholder={t('Find a member by name')} className="h-7 text-xs" onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size="xs" variant="outline" disabled={!text.trim() || busy}>
          <Search />
          {busy ? t('Finding…') : t('Find')}
        </Button>
      </form>
      {found && found.length === 0 ? <p className="text-[11px] text-muted-foreground">{t('Nobody found.')}</p> : null}
      {found && found.length > 0 ? (
        <ul className="divide-y divide-border/40 text-xs">
          {found.map((m) => (
            <li key={m.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate">
                {m.name}
                {m.handle ? <span className="text-muted-foreground"> · {m.handle}</span> : null}
              </span>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  onAdd({ id: m.id, name: m.name })
                  setFound((list) => list?.filter((x) => x.id !== m.id) ?? null)
                }}
              >
                <Plus />
                {t('Add')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

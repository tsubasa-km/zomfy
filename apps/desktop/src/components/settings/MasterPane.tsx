import { useMemo, useState } from 'react'
import { CalendarClock, FileText, FolderOpen, Pencil, Plus, X, Zap } from 'lucide-react'
import { HARNESS_METHODS, type Master, type MasterAsker, type MasterSource, type RelayStatus } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allFolders, useStore } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { openMasterHomeFile } from '@/app/master-chats'
import { pauseMaster, setMasterAskers, updateMaster, useMaster } from '@/features/master'
import { openSettings } from '@/stores/app-overlay-store'
import { openFolderIn } from '@/components/sidebar/FolderMenu'
import { MasterAvatar } from '@/components/master/MasterAvatar'
import { MasterSettingsDialog } from '@/components/master/MasterSettingsDialog'
import { AccessRequestRow } from '@/components/master/AccessRequestRow'
import { AutomationEditorDialog } from '@/components/automations/AutomationEditorDialog'
import { triggerLabel } from '@/components/automations/trigger-labels'
import { allAutomations, useAutomationState, useLoadAutomations, type HostedAutomation } from '@/stores/automation-store'
import { masterAutomations } from '@/lib/master-automation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { SettingsSubsectionHeader } from './settings-form-controls'
import { MemberSearch } from './MasterMemberSearch'
import { RelayStateDot, relayStateLabel } from './RelayPane'
import { t } from '@/i18n/i18n'

// Settings → Master (docs/specs/master/overview.md#how-the-person-talks-to-it): the relay's state, with
// its settings in Settings → Zomfy Relay (docs/specs/relay-settings.md), and the Master: its name,
// avatar, agent and model, its files, Who can ask, schedules and triggers, and Pause.

const ASK_SOURCES: { id: MasterSource; label: string; findId: string; find?: boolean }[] = [
  {
    id: 'discord',
    label: 'Discord',
    findId: t('In Discord, turn on Developer Mode (Settings → Advanced), then right-click your name and choose Copy User ID.')
  },
  { id: 'slack', label: 'Slack', findId: t('In Slack, open your profile, choose ⋮ and Copy member ID.') },
  { id: 'github', label: 'GitHub', findId: t('Your GitHub login, as in github.com/<login>.') },
  { id: 'linear', label: 'Linear', findId: t('In Linear, open your profile; the id is in the URL after /profiles/.'), find: true }
]

function run(task: Promise<unknown>, setError: (error: string | null) => void): void {
  setError(null)
  void task.catch((e) => setError(e instanceof Error ? e.message : String(e)))
}

/** The relay's one-line state here; its settings are in Settings → Zomfy Relay (docs/specs/relay-settings.md). */
function RelaySummary({ status }: { status: RelayStatus | null }) {
  const state = status?.state ?? 'unpaired'
  const sources = status?.sources ?? []
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-background/40 px-4 py-3" data-master-relay>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium" data-relay-state={state}>
          <RelayStateDot state={state} />
          {t('Zomfy Relay')} · {relayStateLabel(state)}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {state === 'unpaired'
            ? t('The Master answers in Zomfy without it; Discord, Slack, GitHub, Linear and webhooks reach it through it.')
            : sources.length > 0
              ? t('Sources: {sources}', { sources: sources.join(', ') })
              : t('No sources configured on the relay yet.')}
        </span>
      </span>
      <Button size="sm" variant="outline" data-master-relay-settings onClick={() => openSettings('relay')}>
        {t('Relay settings')}
      </Button>
    </div>
  )
}

function homeOf(master: Master, folders: { id: string; path: string }[]): string | null {
  return folders.find((w) => w.id === master.homeFolderId)?.path ?? null
}

function AskersEditor({ master, source }: { master: Master; source: (typeof ASK_SOURCES)[number] }) {
  const [owner, setOwner] = useState(master.owner[source.id] ?? '')
  const [newId, setNewId] = useState('')
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const askers = master.askers[source.id] ?? []
  const saveOwner = () => {
    const id = owner.trim()
    if (id === (master.owner[source.id] ?? '')) return
    const next = { ...master.owner }
    if (id) next[source.id] = id
    else delete next[source.id]
    run(updateMaster({ owner: next }), setError)
  }
  const addMember = (id: string, name: string, then?: () => void) => {
    if (askers.some((a) => a.id === id)) return
    const asker: MasterAsker = { id, role: 'member', ...(name ? { name } : {}) }
    run(setMasterAskers(source.id, [...askers, asker]).then(then), setError)
  }
  const add = () => {
    const id = newId.trim()
    if (!id) return
    addMember(id, newName.trim(), () => {
      setNewId('')
      setNewName('')
    })
  }
  return (
    <div className="space-y-1.5 py-2" data-master-askers={source.id}>
      <p className="text-sm font-medium">{source.label}</p>
      <div className="grid gap-1">
        <label className="text-[11px] text-muted-foreground">{t('Your id (the owner)')}</label>
        <Input
          value={owner}
          data-master-owner={source.id}
          placeholder={t('Your {source} id', { source: source.label })}
          onChange={(e) => setOwner(e.target.value)}
          onBlur={saveOwner}
          onKeyDown={(e) => e.key === 'Enter' && saveOwner()}
        />
        <p className="text-[11px] text-muted-foreground">{source.findId}</p>
      </div>
      {askers.length > 0 ? (
        <ul className="divide-y divide-border/40 text-xs">
          {askers.map((a) => (
            <li key={a.id} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate">
                {a.name ? `${a.name} · ` : ''}
                <code>{a.id}</code>
              </span>
              <span className="text-muted-foreground">{a.role === 'owner' ? t('Owner') : t('Member')}</span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t('Remove')}
                onClick={() => run(setMasterAskers(source.id, askers.filter((x) => x.id !== a.id)), setError)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {source.find ? <MemberSearch source={source.id} onAdd={(member) => addMember(member.id, member.name)} /> : null}
      <div className="flex gap-2">
        <Input value={newId} placeholder={t('Their id')} className="h-7 text-xs" onChange={(e) => setNewId(e.target.value)} />
        <Input value={newName} placeholder={t('Name (optional)')} className="h-7 text-xs" onChange={(e) => setNewName(e.target.value)} />
        <Button size="xs" variant="outline" disabled={!newId.trim()} onClick={add}>
          <Plus />
          {t('Add')}
        </Button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

/** The Master's schedules and source triggers, with New schedule / New trigger. */
function MasterAutomations({ master }: { master: Master }) {
  useLoadAutomations()
  const byHost = useAutomationState((s) => s.byHost)
  const automations = useMemo(() => masterAutomations(allAutomations(byHost).filter((a) => a.hostId === LOCAL_HOST)), [byHost])
  const [editor, setEditor] = useState<{ existing: HostedAutomation | null; mode: 'schedule' | 'trigger' } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const names = useMemo(() => new Map<string, string>(), [])
  return (
    <div className="space-y-2 rounded-lg border border-border/60 bg-background/40 px-4 py-3" data-master-automations>
      <div className="flex items-start justify-between gap-2">
        <SettingsSubsectionHeader
          title={t('Schedules and triggers')}
          description={t('Runs in the Master’s home, on this computer while Zomfy runs. A trigger needs the relay.')}
        />
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" data-master-new-schedule onClick={() => setEditor({ existing: null, mode: 'schedule' })}>
            <CalendarClock />
            {t('New schedule')}
          </Button>
          <Button size="sm" variant="outline" data-master-new-trigger onClick={() => setEditor({ existing: null, mode: 'trigger' })}>
            <Zap />
            {t('New trigger')}
          </Button>
        </div>
      </div>
      {automations.length === 0 ? <p className="py-1 text-xs text-muted-foreground">{t('None yet.')}</p> : null}
      <ul className="divide-y divide-border/40">
        {automations.map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-1.5" data-master-automation={a.id}>
            <button
              type="button"
              className="min-w-0 flex-1 text-left hover:underline"
              onClick={() => setEditor({ existing: a, mode: a.trigger.kind === 'schedule' ? 'schedule' : 'trigger' })}
            >
              <span className="block truncate text-sm">{a.name || t('Untitled')}</span>
              <span className="block truncate text-xs text-muted-foreground">{triggerLabel(a.trigger, names)}</span>
            </button>
            <Switch
              checked={a.enabled}
              aria-label={t('Enabled')}
              onCheckedChange={(enabled) => run(harnessRequest(HARNESS_METHODS.automationUpdate, { id: a.id, patch: { enabled } }, a.hostId), setError)}
            />
          </li>
        ))}
      </ul>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <AutomationEditorDialog
        open={editor !== null}
        existing={editor?.existing ?? null}
        defaultFolder={null}
        masterPreset={editor && !editor.existing ? { master, mode: editor.mode } : null}
        onOpenChange={(open) => !open && setEditor(null)}
      />
    </div>
  )
}

function MasterDetail({ master }: { master: Master }) {
  const hosts = useStore((s) => s.hosts)
  const home = useMemo(() => homeOf(master, allFolders({ hosts })), [master, hosts])
  const requests = useMaster((s) => s.accessRequests)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="space-y-4" data-master-detail>
      <div className="flex items-center gap-3">
        <MasterAvatar master={master} size={36} className={master.paused ? 'opacity-50 grayscale' : undefined} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{master.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {master.agent}
            {master.model ? ` · ${master.model}` : ''}
          </p>
        </div>
        <Button size="sm" variant="outline" data-master-edit onClick={() => setEditing(true)}>
          <Pencil />
          {t('Edit')}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" data-master-open-instructions disabled={!home} onClick={() => openMasterHomeFile(master, 'INSTRUCTIONS.md')}>
          <FileText />
          {t('Open INSTRUCTIONS.md')}
        </Button>
        <Button size="sm" variant="outline" data-master-open-memory disabled={!home} onClick={() => openMasterHomeFile(master, 'MEMORY.md')}>
          <FileText />
          {t('Open MEMORY.md')}
        </Button>
        <Button size="sm" variant="outline" disabled={!home} onClick={() => home && openFolderIn('explorer', LOCAL_HOST, home)}>
          <FolderOpen />
          {t('Open home folder')}
        </Button>
      </div>
      <div className="space-y-1 rounded-lg border border-border/60 bg-background/40 px-4 py-3">
        <SettingsSubsectionHeader
          title={t('Who can ask')}
          description={t('Only you and the people listed here can start or steer the Master from a source. Others are told to ask you, and may send an access request.')}
        />
        <div className="divide-y divide-border/40">
          {ASK_SOURCES.map((source) => (
            <AskersEditor key={source.id} master={master} source={source} />
          ))}
        </div>
        {requests.length > 0 ? (
          <div className="border-t border-border/40 pt-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t('Access requests')}</p>
            {requests.map((r) => (
              <AccessRequestRow key={r.id} request={r} master={master} />
            ))}
          </div>
        ) : null}
      </div>
      <MasterAutomations master={master} />
      <div className="space-y-3 rounded-lg border border-border/60 bg-background/40 px-4 py-3">
        <label className="flex items-center justify-between gap-3 text-sm">
          <span className="grid gap-0.5">
            {t('Paused')}
            <span className="text-xs text-muted-foreground">{t('A paused Master takes no new requests; turns already running go on.')}</span>
          </span>
          <Switch checked={master.paused} data-master-pause onCheckedChange={(paused) => run(pauseMaster(paused), setError)} />
        </label>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
      <MasterSettingsDialog open={editing} master={master} onOpenChange={setEditing} />
    </div>
  )
}

export function MasterPane() {
  const status = useMaster((s) => s.relay)
  const master = useMaster((s) => s.master)
  return (
    <div className="space-y-4">
      <RelaySummary status={status} />
      {master ? <MasterDetail master={master} /> : <p className="py-2 text-sm text-muted-foreground">{t('This computer has no Master.')}</p>}
    </div>
  )
}

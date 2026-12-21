import { useState } from 'react'
import { isChatAgentId, type ChatAgentId, type ChatPermissionMode, type Master } from '@zomfy/protocol'
import { LOCAL_HOST } from '@/daemon/hosts'
import { useChatAgents } from '@/lib/chat-agents'
import { updateMaster } from '@/features/master'
import { MODES as PERMISSION_MODES, permissionModeLabel } from '@/components/native-chat/NativeChatPermissionModePicker'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MasterAvatar } from './MasterAvatar'
import { useSaveState } from '@/lib/use-save-state'
import { t } from '@/i18n/i18n'

// Master settings (docs/specs/master/overview.md#how-the-person-talks-to-it): its name, avatar,
// agent, model and permission mode. There is one Master: nothing to create or delete.

interface Draft {
  name: string
  avatar: string
  agent: ChatAgentId
  model: string
  permissionMode: ChatPermissionMode
}

function draftOf(master: Master): Draft {
  return {
    name: master.name,
    avatar: master.avatar ?? '',
    agent: master.agent,
    model: master.model ?? '',
    permissionMode: master.permissionMode
  }
}

export function MasterSettingsDialog({ open, master, onOpenChange }: { open: boolean; master: Master; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-master-editor>
        {open ? <MasterSettingsForm master={master} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function MasterSettingsForm({ master, onDone }: { master: Master; onDone: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(master))
  const [error, setError] = useState<string | null>(null)
  const { agents } = useChatAgents(LOCAL_HOST)
  const readyAgents = agents.filter((a) => a.id !== 'claude' && a.status === 'ready')
  const patch = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }))

  async function save(): Promise<boolean> {
    setError(null)
    try {
      await updateMaster({
        name: draft.name.trim(),
        avatar: draft.avatar.trim() || null,
        agent: draft.agent,
        model: draft.model.trim() || null,
        permissionMode: draft.permissionMode
      })
      onDone()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    }
  }

  // Save is offered once something differs from what the Master has saved.
  const { dirty, saving, save: submit } = useSaveState(draftOf(master), draft, save)
  const canSave = draft.name.trim() !== '' && dirty

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('Master settings')}</DialogTitle>
      </DialogHeader>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave && !saving) void submit()
        }}
      >
        <div className="flex items-end gap-3">
          <MasterAvatar master={{ name: draft.name || '?', avatar: draft.avatar || null }} size={36} />
          <Field label={t('Name')} className="flex-1">
            <Input autoFocus value={draft.name} data-master-field="name" placeholder={t('Master')} onChange={(e) => patch({ name: e.target.value })} />
          </Field>
          <Field label={t('Avatar')} className="w-24">
            <Input value={draft.avatar} data-master-field="avatar" placeholder="🎩" onChange={(e) => patch({ avatar: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Agent')}>
            <Select value={draft.agent} onValueChange={(value) => isChatAgentId(value) && patch({ agent: value })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="claude">
                  <TuiAgentIcon agent="claude" size={14} />
                  Claude
                </SelectItem>
                {readyAgents.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    <TuiAgentIcon agent={a.id} size={14} />
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t('Model')} hint={t('Empty: the agent’s default.')}>
            <Input value={draft.model} data-master-field="model" placeholder={t('Default')} onChange={(e) => patch({ model: e.target.value })} />
          </Field>
        </div>
        <Field label={t('Permission mode')}>
          <Select value={draft.permissionMode} onValueChange={(value) => patch({ permissionMode: value as ChatPermissionMode })}>
            <SelectTrigger className="w-full" data-master-field="permission-mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {PERMISSION_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {permissionModeLabel(mode)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {error ? (
          <p className="text-xs text-destructive" data-master-error>
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onDone}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={!canSave || saving} data-master-save>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`grid min-w-0 gap-1.5 ${className ?? ''}`}>
      <Label className="text-xs">{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Folder, FolderOpen } from 'lucide-react'
import { useStore } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { projectDefaults } from '@/features/add-project'
import { updateHostSettings, useHostSettings } from '@/stores/host-settings-store'
import { canPickOn, pickHostFolder } from '@/lib/host-folder-picker'
import { projectParents } from '@/lib/projects-folder-suggestions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsRow } from './settings-form-controls'
import { t } from '@/i18n/i18n'

/** The parent of what Zomfy creates and clones on the host (docs/specs/projects-by-name.md); empty is the default, shown as the placeholder. */
export function ProjectsFolderRow({ hostId }: { hostId: HostAddress }) {
  const settings = useHostSettings(hostId)
  const projects = useStore((s) => s.hosts[hostId]?.harness?.projects)
  const saved = settings?.projectsFolder ?? ''
  const [draft, setDraft] = useState(saved)
  const [previous, setPrevious] = useState(saved)
  const [fallback, setFallback] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (saved !== previous) {
    setPrevious(saved)
    setDraft(saved)
  }
  useEffect(() => {
    // Asked while nothing is set, so the answer is the host's own default.
    if (settings && !saved) void projectDefaults(hostId).then((d) => setFallback(d.projectsFolder), () => undefined)
  }, [hostId, settings, saved])
  const suggestions = useMemo(() => projectParents((projects ?? []).map((p) => p.path), saved || fallback), [projects, saved, fallback])

  async function save(folder: string) {
    setError(null)
    setDraft(folder)
    if (folder.trim() === saved) return
    try {
      const next = await updateHostSettings(hostId, { projectsFolder: folder.trim() })
      setDraft(next.projectsFolder ?? '')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function browse() {
    const picked = await pickHostFolder(hostId, t('Projects folder'), draft || fallback)
    if (!picked) return
    if (picked.hostId !== hostId) return setError(t('Pick a folder on this host.'))
    await save(picked.path)
  }

  return (
    <SettingsRow
      label={t('Projects folder')}
      keywords={['project', 'folder', 'create', 'clone', 'directory', 'path']}
      alignTop
      control={
        <div className="w-96 max-w-full space-y-1.5" data-setting="projects-folder">
          <div className="flex gap-1.5">
            <Input
              value={draft}
              placeholder={fallback}
              disabled={!settings}
              aria-label={t('Projects folder')}
              aria-invalid={error ? true : undefined}
              spellCheck={false}
              autoComplete="off"
              className="h-8 min-w-0 flex-1 font-mono text-xs"
              onChange={(e) => {
                setDraft(e.target.value)
                setError(null)
              }}
              onBlur={() => void save(draft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save(draft)
              }}
            />
            {canPickOn(hostId) && (
              <Button type="button" variant="outline" size="icon-sm" aria-label={t('Browse…')} title={t('Browse…')} disabled={!settings} onClick={() => void browse()}>
                <FolderOpen className="size-3.5" />
              </Button>
            )}
          </div>
          {error && (
            <p className="text-[11px] break-words text-destructive" role="alert" data-projects-folder-error>
              {error}
            </p>
          )}
          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5" data-projects-folder-suggestions>
              {suggestions.map((path) => (
                <button
                  key={path}
                  type="button"
                  disabled={!settings}
                  title={path}
                  // The field's blur would save what is typed there first.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void save(path)}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-dashed border-border px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <Folder className="size-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{path}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      }
    />
  )
}

import { useEffect, useId, useState, type ReactNode } from 'react'
import { ImagePlus, RotateCcw } from 'lucide-react'
import { isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import type { ProjectIconChoice, ProjectIconImage } from '@zomfy/protocol'
import { hostForPath } from '@/daemon-connection'
import { loadProjectIcon, loadProjectIconCandidates } from '@/features/project-icons'
import type { HostedProject } from '@/session-store'
import { InitialsMark } from '@/components/sidebar/project-mark'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// Project Settings' icon row (docs/specs/project-icons.md): the images found in the project's folder, the
// initials and an image file, as tiles, the one in use ringed; `Automatic` is what Zomfy finds (null).

export function ProjectIconField({
  project,
  name,
  value,
  onChange
}: {
  project: HostedProject
  name: string
  value: ProjectIconChoice | null
  onChange: (value: ProjectIconChoice | null) => void
}) {
  const [found, setFound] = useState<ProjectIconImage[]>([])
  const [automatic, setAutomatic] = useState<ProjectIconImage | null>(null)
  /** A chosen file that is not among those found. */
  const [own, setOwn] = useState<ProjectIconImage | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const saved = project.icon?.kind === 'file' ? project.icon.path : null

  useEffect(() => {
    let gone = false
    const ref = { hostId: project.hostId, projectId: project.id }
    const keep = <T,>(set: (value: T) => void) => (value: T) => {
      if (!gone) set(value)
    }
    // Without its host there is only the choice itself to show.
    loadProjectIconCandidates(ref).then(keep(setFound), () => undefined)
    loadProjectIcon(ref, null).then(keep(setAutomatic), () => undefined)
    if (saved) loadProjectIcon(ref, { kind: 'file', path: saved }).then(keep(setOwn), () => undefined)
    return () => {
      gone = true
    }
  }, [project.hostId, project.id, saved])

  async function take(picked: string) {
    const file = picked.trim()
    if (!file) return
    setError(null)
    try {
      setOwn(await loadProjectIcon({ hostId: project.hostId, projectId: project.id }, { kind: 'file', path: file }))
      onChange({ kind: 'file', path: file })
      setPath(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function browse() {
    const picked = await open({ title: t('Project icon'), filters: [{ name: t('Images'), extensions: ['svg', 'png', 'ico', 'webp', 'jpg', 'jpeg'] }] })
    if (typeof picked !== 'string') return
    const where = hostForPath(picked)
    if (where.hostId !== project.hostId) return setError(t('Pick a file on the same host as the project.'))
    await take(where.path)
  }

  const images = own && !found.some((i) => i.path === own.path) ? [...found, own] : found
  const inUse = value === null ? (automatic?.path ?? null) : value.kind === 'file' ? value.path : null
  return (
    <div className="space-y-2" data-project-icon-field>
      <div className="flex flex-wrap items-center gap-1.5">
        <div role="radiogroup" aria-label={t('Icon')} className="flex flex-wrap items-center gap-1.5">
          {images.map((image) => (
            <Tile key={image.path} label={image.path} selected={inUse === image.path} onPick={() => onChange({ kind: 'file', path: image.path })}>
              <img src={image.dataUrl} alt="" draggable={false} className="size-5 rounded-[3px] bg-white object-contain" />
            </Tile>
          ))}
          <Tile label={t('Initials')} selected={inUse === null} onPick={() => onChange({ kind: 'initials' })}>
            <InitialsMark name={name} />
          </Tile>
        </div>
        <button
          type="button"
          aria-label={t('Choose an image file')}
          title={t('Choose an image file')}
          aria-expanded={path !== null}
          data-project-icon-file
          className="flex size-9 items-center justify-center rounded-md border border-dashed border-border text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={() => {
            setError(null)
            setPath(path === null ? '' : null)
          }}
        >
          <ImagePlus className="size-4" />
        </button>
        <Button type="button" variant="ghost" size="sm" className="ml-auto" disabled={value === null} data-project-icon-automatic onClick={() => onChange(null)}>
          <RotateCcw className="size-3.5" />
          {t('Automatic')}
        </Button>
      </div>
      {path !== null && (
        <div className="flex gap-2">
          <Input
            autoFocus
            value={path}
            aria-label={t('Image file')}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            placeholder="public/favicon.svg"
            className="font-mono text-xs"
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              void take(path)
            }}
            onBlur={() => void take(path)}
          />
          {isTauri() && (
            <Button type="button" variant="outline" onClick={() => void browse()}>
              {t('Browse…')}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p id={errorId} className="text-xs break-words text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function Tile({ label, selected, onPick, children }: { label: string; selected: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onPick}
      className={cn(
        'flex size-9 items-center justify-center rounded-md border border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        selected && 'border-primary ring-1 ring-primary'
      )}
    >
      {children}
    </button>
  )
}

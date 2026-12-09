import { FileText, FolderGit2, Globe, User, type LucideIcon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { REPO_QUICK_COMMANDS_PATH, type QuickCommandPlace } from '@/lib/quick-commands'
import { cn } from '@/lib/utils'
import { openEditorTab } from '@/session-store'
import { t } from '@/i18n/i18n'

// The three places a quick command is saved to (docs/specs/quick-command-destinations.md), each with
// one icon used everywhere a quick command is shown.

const PLACE_ICONS: Record<QuickCommandPlace, LucideIcon> = { everywhere: Globe, me: User, repository: FolderGit2 }

export const QUICK_COMMAND_PLACES: QuickCommandPlace[] = ['everywhere', 'me', 'repository']

export function placeName(place: QuickCommandPlace): string {
  if (place === 'everywhere') return t('Everywhere')
  return place === 'me' ? t('Me') : t('Repository')
}

/**
 * A quick command's place, small and muted beside its name; `broken`, in the error colour, stands for a
 * repository's `.zomfy/quick-commands.yaml` that cannot be read.
 */
export function PlaceMark({ place, broken = false }: { place: QuickCommandPlace; broken?: boolean }) {
  const Icon = PLACE_ICONS[place]
  const name = broken ? t("The repository's commands file cannot be read") : placeName(place)
  return (
    <span role="img" aria-label={name} title={broken ? undefined : name} data-place-mark={broken ? 'broken' : place} className="flex shrink-0">
      <Icon className={cn('size-3', broken ? 'text-destructive' : 'text-muted-foreground/70')} />
    </span>
  )
}

/** The folder's `.zomfy/quick-commands.yaml` in an editor tab. */
export function openRepoCommandsFile(folderId: string): void {
  openEditorTab({ folderId, kind: 'file', path: REPO_QUICK_COMMANDS_PATH, staged: false })
}

const ITEM_CLASS =
  'h-auto min-w-[4.75rem] flex-col gap-1 px-3 py-2 text-[11px] font-normal data-[state=on]:border-foreground/20 data-[state=on]:bg-foreground/10 data-[state=on]:text-foreground data-[state=on]:shadow-xs data-[state=on]:hover:bg-foreground/15'

export interface QuickCommandPlacesProps {
  value: QuickCommandPlace
  onChange: (place: QuickCommandPlace) => void
  /** No project: `me` cannot be chosen. */
  projectId: string | null
  repository: 'ready' | 'broken' | 'disabled'
  /** The repository's file, under the buttons while `repository` is chosen. */
  file: string | null
  /** The parser's message for a file that cannot be read. */
  fileError: string | null
  onOpenFile: () => void
}

/** Three icon buttons with short names under them; the repository's file path and an open button below. */
export function QuickCommandPlaces({ value, onChange, projectId, repository, file, fileError, onOpenFile }: QuickCommandPlacesProps) {
  const disabled = (place: QuickCommandPlace) => (place === 'me' ? !projectId : place === 'repository' && repository === 'disabled')
  return (
    <div className="space-y-2">
      <ToggleGroup
        type="single"
        variant="outline"
        value={value}
        onValueChange={(next) => {
          const place = QUICK_COMMAND_PLACES.find((p) => p === next)
          if (place && !disabled(place)) onChange(place)
        }}
        className="justify-start"
      >
        {QUICK_COMMAND_PLACES.map((place) => {
          const Icon = PLACE_ICONS[place]
          const broken = place === 'repository' && repository === 'broken'
          return (
            <ToggleGroupItem
              key={place}
              value={place}
              disabled={disabled(place)}
              aria-label={placeName(place)}
              title={broken ? (fileError ?? undefined) : undefined}
              data-place={place}
              data-place-state={place === 'repository' ? repository : undefined}
              className={cn(ITEM_CLASS, broken && 'text-destructive data-[state=on]:text-destructive')}
            >
              <Icon className="size-4" />
              <span>{placeName(place)}</span>
            </ToggleGroupItem>
          )
        })}
      </ToggleGroup>
      {value === 'repository' && file && (
        <div className="flex min-w-0 items-center gap-1.5" data-place-file>
          <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground" title={file}>
            {file}
          </span>
          <button
            type="button"
            onClick={onOpenFile}
            aria-label={t('Open file')}
            title={t('Open file')}
            data-place-open-file
            className="shrink-0 cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <FileText className="size-3.5" />
          </button>
        </div>
      )}
      {value === 'repository' && fileError && <p className="text-[11px] text-destructive">{fileError}</p>}
    </div>
  )
}

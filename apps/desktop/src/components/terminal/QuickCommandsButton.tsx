import { useState } from 'react'
import { ChevronDown, FolderGit2, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { tuiAgentSpec } from '@zomfy/protocol'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { requestQuickCommandEditor } from '@/components/terminal/QuickCommandDialog'
import {
  REPO_QUICK_COMMANDS_PATH,
  commandsForProject,
  newQuickCommand,
  removeQuickCommand,
  runQuickCommandInNewTab,
  useFolderQuickCommands,
  type RunnableQuickCommand
} from '@/lib/quick-commands'
import { cn } from '@/lib/utils'
import { allFolders, openEditorTab, useStore } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'

// Ported from Orca's TabBarQuickCommandsButton / TabBarQuickCommandsMenu / TabBarQuickCommandItem.

const SEARCH_THRESHOLD = 6
const RECENT_KEY = 'zomfy.quick-command-recent'

function readRecent(folderId: string): string | null {
  try {
    return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}') as Record<string, string>)[folderId] ?? null
  } catch {
    return null
  }
}

function writeRecent(folderId: string, id: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}') as Record<string, string>
    localStorage.setItem(RECENT_KEY, JSON.stringify({ ...all, [folderId]: id }))
  } catch {
    // Remembering the last command is a convenience only.
  }
}

export function commandBody(command: RunnableQuickCommand): string {
  return command.action === 'agent-prompt'
    ? `${tuiAgentSpec(command.agent)?.label ?? command.agent}: ${command.prompt}`
    : command.command
}

export function QuickCommandIcon({ command, size = 12 }: { command: RunnableQuickCommand; size?: number }) {
  return command.action === 'agent-prompt' ? (
    <span className="flex shrink-0 items-center justify-center text-muted-foreground">
      <TuiAgentIcon agent={command.agent} size={size} />
    </span>
  ) : (
    <Play className="size-3 shrink-0 text-muted-foreground" fill="currentColor" strokeWidth={0} />
  )
}

/**
 * The mark of a repository's command (docs/specs/repo-zomfy-folder.md); `broken`, in the error
 * colour, stands for a `.zomfy/quick-commands.yaml` that cannot be read.
 */
export function RepoMark({ broken = false }: { broken?: boolean }) {
  const name = broken ? t("The repository's commands file cannot be read") : t('Repository command')
  return (
    <span role="img" aria-label={name} title={broken ? undefined : name} data-repo-mark={broken ? 'broken' : 'ok'} className="flex shrink-0">
      <FolderGit2 className={cn('size-3', broken ? 'text-destructive' : 'text-muted-foreground/70')} />
    </span>
  )
}

/** The folder's `.zomfy/quick-commands.yaml` in an editor tab: saving the file is how its commands are edited. */
export function openRepoCommandsFile(folderId: string): void {
  openEditorTab({ folderId, kind: 'file', path: REPO_QUICK_COMMANDS_PATH, staged: false })
}

/** Runs saved commands in new tabs of this workspace; shown in the tab strip next to "+". */
export function QuickCommandsButton({ folderId: folderId }: { folderId: string }) {
  const hostId = useStore((s) => allFolders(s).find((w) => w.id === folderId)?.hostId ?? LOCAL_HOST)
  const projectId = useStore((s) => allFolders(s).find((w) => w.id === folderId)?.projectId ?? null)
  const { own, repo } = useFolderQuickCommands(hostId, projectId ? folderId : null)
  const { project, global } = commandsForProject(own, projectId)
  const all: RunnableQuickCommand[] = [...project, ...global, ...repo.commands]
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [recentId, setRecentId] = useState(() => readRecent(folderId))
  const mostRecent = all.find((c) => c.id === recentId) ?? all[0] ?? null

  const add = () =>
    requestQuickCommandEditor({
      folderId: folderId,
      hostId,
      mode: 'add',
      command: newQuickCommand(projectId ? { type: 'project', projectId } : { type: 'global' })
    })
  const run = (command: RunnableQuickCommand) => {
    setOpen(false)
    setRecentId(command.id)
    writeRecent(folderId, command.id)
    runQuickCommandInNewTab(folderId, command)
  }

  if (all.length === 0 && !repo.error) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={add}
            data-quick-commands-add
            className="my-auto ml-1 flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-muted-foreground hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
            aria-label={t('Add quick command')}
          >
            <Play className="size-3.5" />
            <span data-quick-commands-label className="text-[12px] font-medium">{t('Quick command')}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {projectId ? t('Save a quick command for this project') : t('Save a quick command for this folder')}
        </TooltipContent>
      </Tooltip>
    )
  }

  const matches = (c: RunnableQuickCommand) => {
    const q = query.trim().toLowerCase()
    return !q || c.label.toLowerCase().includes(q) || commandBody(c).toLowerCase().includes(q)
  }
  const shownProject = project.filter(matches)
  const shownGlobal = global.filter(matches)
  const shownRepo = repo.commands.filter(matches)
  const innerButton =
    'flex items-center bg-transparent leading-none text-muted-foreground hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none'

  const renderItem = (command: RunnableQuickCommand) => (
    <CommandItem
      key={`${'source' in command ? 'repo' : 'own'}:${command.id}`}
      value={`${'source' in command ? 'repo' : 'own'}:${command.id}`}
      onSelect={() => run(command)}
      data-quick-command={command.label}
      className="group/qc mx-1 my-0.5 cursor-pointer items-center gap-2 rounded-[7px] px-2 py-1.5 text-[12px] leading-5 data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
    >
      <QuickCommandIcon command={command} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-foreground">{command.label}</span>
        <span className="block truncate font-mono text-[11px] text-muted-foreground">{commandBody(command)}</span>
      </span>
      {'source' in command && <RepoMark />}
      <span
        role="group"
        aria-label={t('Quick command actions')}
        className="flex shrink-0 items-center gap-0.5 transition-opacity can-hover:opacity-0 group-hover/qc:opacity-100 group-data-[selected=true]/qc:opacity-100"
      >
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
            if ('source' in command) openRepoCommandsFile(folderId)
            else requestQuickCommandEditor({ folderId: folderId, hostId, mode: 'edit', command })
          }}
          className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t('Edit {label}', { label: command.label })}
        >
          <Pencil className="size-3" />
        </button>
        {/* A repository's command is removed by editing its file. */}
        {!('source' in command) && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              void removeQuickCommand(hostId, command.id)
            }}
            className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
            aria-label={t('Remove {label}', { label: command.label })}
          >
            <Trash2 className="size-3" />
          </button>
        )}
      </span>
    </CommandItem>
  )

  return (
    <div className="my-auto ml-1 flex h-7 shrink-0 items-stretch overflow-hidden rounded-md border border-border/60 text-muted-foreground">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => mostRecent && run(mostRecent)}
            data-quick-commands-run
            className={cn(innerButton, 'gap-1.5 rounded-l-md rounded-r-none px-1.5')}
            aria-label={mostRecent ? t('Run quick command: {label}', { label: mostRecent.label }) : t('Run quick command')}
          >
            <Play className="size-3 shrink-0" fill="currentColor" strokeWidth={0} />
            <span className="max-w-[160px] truncate text-[12px] font-medium">{mostRecent?.label ?? t('Run')}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {mostRecent?.action === 'agent-prompt'
            ? t('Start {agent}: {prompt}', { agent: tuiAgentSpec(mostRecent.agent)?.label ?? mostRecent.agent, prompt: mostRecent.prompt })
            : t('Run: {command}', { command: mostRecent ? commandBody(mostRecent) : '' })}
        </TooltipContent>
      </Tooltip>
      <DropdownMenu
        modal={false}
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) setQuery('')
        }}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-quick-commands-menu
            className={cn(innerButton, 'justify-center rounded-l-none rounded-r-md border-l border-border/60 px-1')}
            aria-label={t('More quick commands')}
          >
            <ChevronDown className="size-3" strokeWidth={2.5} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="bottom" sideOffset={6} className="w-80 p-0">
          <Command shouldFilter={false} loop className="bg-transparent">
            {all.length >= SEARCH_THRESHOLD && (
              <CommandInput
                autoFocus
                placeholder={t('Search quick commands...')}
                value={query}
                onValueChange={setQuery}
                className="h-9 py-2 text-[12px]"
                wrapperClassName="border-b border-border/50 px-2"
                iconClassName="h-3.5 w-3.5"
              />
            )}
            <CommandList className="max-h-72 py-1">
              {shownProject.length + shownGlobal.length + shownRepo.length === 0 && !repo.error && (
                <CommandEmpty className="py-4 text-center text-[11px]">
                  {query.trim() ? t('No quick commands match') : t('No quick commands')}
                </CommandEmpty>
              )}
              {shownProject.map(renderItem)}
              {shownProject.length > 0 && shownGlobal.length > 0 && <CommandSeparator className="my-1" />}
              {shownGlobal.map(renderItem)}
              {shownProject.length + shownGlobal.length > 0 && (shownRepo.length > 0 || repo.error) && <CommandSeparator className="my-1" />}
              {repo.error && (
                <CommandItem
                  value="repo-commands-error"
                  onSelect={() => {
                    setOpen(false)
                    openRepoCommandsFile(folderId)
                  }}
                  title={repo.error.message}
                  data-repo-commands-error
                  className="mx-1 my-0.5 cursor-pointer items-center gap-2 rounded-[7px] px-2 py-1.5 font-mono text-[11px] text-muted-foreground data-[selected=true]:bg-accent"
                >
                  <RepoMark broken />
                  <span className="min-w-0 flex-1 truncate">{REPO_QUICK_COMMANDS_PATH}</span>
                </CommandItem>
              )}
              {shownRepo.map(renderItem)}
            </CommandList>
            <div className="border-t border-border/50 p-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  add()
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2 py-1.5 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Plus className="size-3.5" />
                {t('Quick command')}
              </button>
            </div>
          </Command>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

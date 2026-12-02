import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { FileIcon, FolderIcon } from '@/components/FileIcon'
import { Ellipsis, FilePlus, FolderPlus, ListCollapse, Loader2, RefreshCw, X } from 'lucide-react'
import { HARNESS_METHODS, type FileEntry, type GitChange } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allWorkspaces, closeEditorTab, getState, moveEditorTabs, openEditorTab, previewEditorFile, setRightSidebar, useStore } from '@/session-store'
import { keepTab } from '@/stores/tab-layout-store'
import { GIT_STATUS_COLOR, GIT_STATUS_LETTER, useGitStatus } from '@/hooks/use-git-status'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { DragChip } from '@/components/PointerDragLayer'
import { filePathDrag } from '@/lib/file-path-drag'
import { registerExplorerDropTarget } from '@/lib/native-file-drop'
import { cn } from '@/lib/utils'
import { OpenTerminalItem, openWorkspaceIn } from '@/components/sidebar/WorkspaceMenu'
import { FileExplorerRow, type FileExplorerRowActions } from './FileExplorerRow'
import { InlineInputRow, type InlineInput } from './file-explorer-inline-input'
import { PermanentDeleteDialog } from './file-explorer-delete-dialog'
import { OverwriteDropDialog, type DropConflict } from './file-explorer-overwrite-dialog'
import { canOpenFileExternally, openFileWithDefaultApp } from '@/lib/open-file-externally'
import { absolutePath, ancestorsOf, baseName, copyText, isWithin, joinPath, parentDir, revealInFileManager } from './explorer-paths'
import { useExplorerKeys } from './use-explorer-keys'
import { requestFindInFolder } from './search-requests'
import { t } from '@/i18n/i18n'

// Orca's FileExplorer (toolbar, rows, inline input, keys, drag-drop move, auto-reveal), rendered
// as one flat list of visible rows so keyboard navigation walks the same order the eye does.

type DirState = FileEntry[] | 'loading' | { error: string }
type CopyError = { key: string; name?: string; reason?: string }
type CopyResult = { copied: number; errors: CopyError[] }
type CopyStart = { status: 'complete'; result: CopyResult } | { status: 'conflict'; id: number; names: string[] }
type Row =
  | { kind: 'entry'; entry: FileEntry; depth: number }
  | { kind: 'input'; input: InlineInput }
  | { kind: 'error'; message: string }

const DRAG_EXPAND_MS = 600
const isMac = navigator.userAgent.includes('Mac')

export function FileExplorer({ workspaceId, rootName }: { workspaceId: string; rootName: string }) {
  const [children, setChildren] = useState<Record<string, DirState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['']))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [inline, setInline] = useState<InlineInput | null>(null)
  const [pendingDelete, setPendingDelete] = useState<{ paths: string[]; reason: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dropDir, setDropDir] = useState<string | null>(null)
  const [externalDropDir, setExternalDropDir] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [copyConflict, setCopyConflict] = useState<DropConflict | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const { status, refresh: refreshGit } = useGitStatus(workspaceId)
  const explorerRef = useRef<HTMLDivElement>(null)
  const copyJob = useRef<{ cancel?: () => void } | null>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  const revealRef = useRef<string | null>(null)
  const dragExpand = useRef<{ dir: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const workspacePath = useStore((s) => allWorkspaces(s).find((w) => w.id === workspaceId)?.path ?? '')
  const hostId = useStore((s) => allWorkspaces(s).find((w) => w.id === workspaceId)?.hostId ?? null)
  const acceptsExternalFiles = Boolean(workspacePath && (hostId === 'local' || hostId?.startsWith('wsl:')))
  const activeFile = useStore((s) => {
    const tab = s.editorTabs.find((t) => t.id === s.activeSessionByWorkspace[workspaceId])
    return tab?.workspaceId === workspaceId && tab.kind === 'file' ? tab.path : null
  })

  const load = useCallback(
    (dir: string) =>
      harnessRequest(HARNESS_METHODS.fsList, { workspaceId, dir })
        .then((list) => setChildren((c) => ({ ...c, [dir]: list })))
        .catch((e: unknown) => setChildren((c) => ({ ...c, [dir]: { error: message(e) } }))),
    [workspaceId]
  )

  /** Reloads every open folder; listings are small and this keeps moves and renames simple. */
  const reloadOpen = useCallback(
    async (open: Set<string> = expanded) => {
      await Promise.all([...open].map(load))
      refreshGit()
    },
    [expanded, load, refreshGit]
  )

  function expand(dirs: string[]) {
    if (dirs.length === 0) return
    setExpanded((current) => (dirs.every((d) => current.has(d)) ? current : new Set([...current, ...dirs])))
  }

  // Open folders load their listing the first time they are shown.
  useEffect(() => {
    const missing = [...expanded].filter((dir) => children[dir] === undefined)
    if (missing.length === 0) return
    setChildren((c) => ({ ...c, ...Object.fromEntries(missing.map((dir) => [dir, 'loading' as const])) }))
    for (const dir of missing) void load(dir)
  }, [expanded, children, load])

  function toggle(dir: string) {
    if (!expanded.has(dir)) return expand([dir])
    setExpanded((current) => {
      const next = new Set(current)
      next.delete(dir)
      return next
    })
  }

  // Orca's useFileExplorerAutoReveal: the active editor's file is expanded to and selected.
  useEffect(() => {
    if (!activeFile) return
    expand(ancestorsOf(activeFile))
    setSelected(new Set([activeFile]))
    setAnchor(activeFile)
    revealRef.current = activeFile
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reveal only when the active file changes
  }, [activeFile])

  const rows = useMemo(() => {
    const out: Row[] = []
    const walk = (dir: string, depth: number) => {
      if (inline && inline.type !== 'rename' && inline.parentDir === dir) out.push({ kind: 'input', input: { ...inline, depth } })
      const state = children[dir]
      if (!Array.isArray(state)) {
        if (depth === 0 && state && state !== 'loading') out.push({ kind: 'error', message: state.error })
        return
      }
      for (const entry of state) {
        if (inline?.type === 'rename' && inline.path === entry.path) out.push({ kind: 'input', input: { ...inline, depth } })
        else out.push({ kind: 'entry', entry, depth })
        if (entry.kind === 'dir' && expanded.has(entry.path)) walk(entry.path, depth + 1)
      }
    }
    walk('', 0)
    return out
  }, [children, expanded, inline])
  const entries = useMemo(() => rows.flatMap((r) => (r.kind === 'entry' ? [r.entry] : [])), [rows])

  useEffect(() => {
    const path = revealRef.current
    const row = path && treeRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)
    if (!row) return
    revealRef.current = null
    row.scrollIntoView({ block: 'nearest' })
  }, [rows])

  const changes = useMemo(() => {
    const map = new Map<string, GitChange>()
    for (const change of [...(status?.staged ?? []), ...(status?.unstaged ?? [])]) map.set(change.path, change)
    return map
  }, [status])

  // No watcher yet: a changed git status or a refocused window is the cue that files moved on disk.
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  const changeKey = useMemo(() => [...changes.keys()].sort().join('\0'), [changes])
  useEffect(() => {
    const reload = () => void Promise.all([...expandedRef.current].map(load))
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [changeKey, load])

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(message(e))
    }
  }, [])

  function selectionFor(entry: FileEntry): string[] {
    return selected.has(entry.path) && selected.size > 1 ? [...selected] : [entry.path]
  }

  function select(path: string) {
    setSelected(new Set([path]))
    setAnchor(path)
  }

  function selectRange(to: string) {
    const paths = entries.map((e) => e.path)
    const [a, b] = [paths.indexOf(anchor ?? to), paths.indexOf(to)].sort((x, y) => x - y)
    setSelected(new Set(paths.slice(Math.max(0, a!), b! + 1)))
  }

  function activate(entry: FileEntry) {
    if (entry.kind === 'dir') toggle(entry.path)
    else previewEditorFile(workspaceId, entry.path)
  }

  /** A double click keeps the file's tab, which a single click opened as a preview. */
  function onRowDoubleClick(entry: FileEntry) {
    if (entry.kind === 'dir') return
    const tab = getState().editorTabs.find((t) => t.workspaceId === workspaceId && t.kind === 'file' && t.path === entry.path && !t.staged)
    if (tab) keepTab(tab.id)
  }

  function onRowClick(entry: FileEntry, event: React.MouseEvent) {
    if (event.shiftKey && anchor) return selectRange(entry.path)
    if (isMac ? event.metaKey : event.ctrlKey) {
      setSelected((current) => {
        const next = new Set(current)
        if (next.has(entry.path)) next.delete(entry.path)
        else next.add(entry.path)
        return next
      })
      setAnchor(entry.path)
      return
    }
    select(entry.path)
    activate(entry)
  }

  function startNew(type: 'file' | 'folder', dir: string) {
    expand([...ancestorsOf(joinPath(dir, 'x'))])
    setInline({ type, parentDir: dir, depth: 0 })
  }

  async function submitInline(value: string) {
    const input = inline
    setInline(null)
    const name = value.trim()
    if (!input || !name) return
    if (input.type === 'rename') {
      if (name === input.name) return
      const to = joinPath(parentDir(input.path), name)
      await run(async () => {
        await harnessRequest(HARNESS_METHODS.fsRename, { workspaceId, from: input.path, to })
        await afterMove([[input.path, to]])
      })
      return
    }
    const path = joinPath(input.parentDir, name)
    await run(async () => {
      await harnessRequest(HARNESS_METHODS.fsCreate, { workspaceId, path, kind: input.type === 'folder' ? 'dir' : 'file' })
      await reloadOpen()
      select(path)
      revealRef.current = path
      if (input.type === 'file') openEditorTab({ workspaceId, kind: 'file', path, staged: false })
    })
  }

  /** Keeps expanded folders and the selection on entries that moved. */
  async function afterMove(moves: [from: string, to: string][]) {
    const remap = (p: string) => {
      const move = moves.find(([from]) => isWithin(p, from))
      return move ? move[1] + p.slice(move[0].length) : p
    }
    const open = new Set([...expanded].map(remap))
    for (const [from, to] of moves) {
      if (parentDir(to)) open.add(parentDir(to))
      moveEditorTabs(workspaceId, from, to)
    }
    setExpanded(open)
    setChildren((c) => Object.fromEntries(Object.entries(c).filter(([dir]) => !moves.some(([from]) => isWithin(dir, from)))))
    await reloadOpen(open)
    setSelected(new Set(moves.map(([, to]) => to)))
    setAnchor(moves[0]?.[1] ?? null)
    revealRef.current = moves[0]?.[1] ?? null
  }

  async function remove(paths: string[], permanent: boolean) {
    await run(async () => {
      const result = await harnessRequest(HARNESS_METHODS.fsDelete, { workspaceId, paths, permanent })
      if (result.status === 'trash-unavailable') {
        setPendingDelete({ paths, reason: result.reason })
        return
      }
      // Clean editor tabs of deleted files close; unsaved ones stay so no edit is lost.
      for (const tab of getState().editorTabs) {
        if (tab.workspaceId === workspaceId && tab.kind === 'file' && !tab.dirty && paths.some((p) => isWithin(tab.path, p))) {
          closeEditorTab(tab.id)
        }
      }
      setSelected(new Set())
      await reloadOpen()
    })
  }

  function copyPaths(paths: string[], kind: 'absolute' | 'relative') {
    copyText(paths.map((p) => (kind === 'absolute' ? absolutePath(workspacePath, p) : p)).join('\n'))
  }

  function startRename(entry: FileEntry) {
    setInline({ type: 'rename', path: entry.path, name: entry.name, isDir: entry.kind === 'dir', depth: 0 })
  }

  function actionsFor(entry: FileEntry): FileExplorerRowActions {
    return {
      onStartNew: startNew,
      onStartRename: startRename,
      onDuplicate: (e) =>
        void run(async () => {
          const copy = await harnessRequest(HARNESS_METHODS.fsDuplicate, { workspaceId, path: e.path })
          await reloadOpen()
          select(copy.path)
          revealRef.current = copy.path
        }),
      onCopyPaths: (kind) => copyPaths(selectionFor(entry), kind),
      onReveal: (e) => hostId && revealInFileManager(hostId, workspacePath, e.path, e.kind === 'dir'),
      onOpenDefault: canOpenFileExternally(workspaceId) ? (e) => openFileWithDefaultApp(workspaceId, e.path) : null,
      onFindInFolder: (e) => {
        requestFindInFolder(workspaceId, `${e.path}/**`)
        setRightSidebar({ open: true, tab: 'search' })
      },
      onDelete: () => void remove(selectionFor(entry), false)
    }
  }

  const onTreeKeyDown = useExplorerKeys({
    entries,
    expanded,
    disabled: inline !== null,
    treeRef,
    select,
    selectRange,
    clearSelection: () => setSelected(new Set()),
    expand: (dir) => expand([dir]),
    collapse: toggle,
    activate,
    rename: startRename,
    remove: (entry) => void remove(selectionFor(entry), false),
    copyPaths: (entry, kind) => copyPaths(selectionFor(entry), kind)
  })

  // ── Drag and drop move (Orca's useFileExplorerRowDrag / useFileExplorerMoveDrop) ──

  function clearDragExpand() {
    if (dragExpand.current) clearTimeout(dragExpand.current.timer)
    dragExpand.current = null
  }

  /** The folder a drop on `hit` lands in, and the collapsed folder that hovering there opens. */
  function dropDirAt(hit: Element): { dir: string; hoverDir: string | null } {
    const row = hit.closest<HTMLElement>('[data-file-explorer-row]')
    const path = row?.dataset.path
    if (!row || path === undefined) return { dir: '', hoverDir: null }
    const isDir = row.dataset.entryKind === 'dir'
    return { dir: isDir ? path : parentDir(path), hoverDir: isDir ? path : null }
  }

  const copyDroppedFiles = useEffectEvent((hit: Element, paths: string[]) => {
    if (copyJob.current) return
    const { dir } = dropDirAt(hit)
    const job: { cancel?: () => void } = {}
    copyJob.current = job
    setError(null)
    setCopying(true)
    void (async () => {
      try {
        const started = await invoke<CopyStart>('copy_dropped_files', {
          host: hostId,
          root: workspacePath,
          dir,
          paths
        })
        let result: CopyResult | null
        if (started.status === 'conflict') {
          const overwrite = copyJob.current === job && await new Promise<boolean>((decide) => {
            job.cancel = () => decide(false)
            setCopying(false)
            setCopyConflict({ folder: dir || rootName, names: started.names, decide })
          })
          if (copyJob.current === job) {
            setCopyConflict(null)
            setCopying(overwrite)
          }
          result = await invoke<CopyResult | null>('resolve_dropped_copy', { id: started.id, overwrite })
        } else {
          result = started.result
        }
        if (!result || copyJob.current !== job) return
        if (result.copied > 0) {
          await load(dir)
          expand([dir])
          refreshGit()
        }
        if (result.errors.length > 0) setError(result.errors.map(copyErrorMessage).join('\n'))
      } catch (e) {
        if (copyJob.current === job) setError(copyErrorMessage(e))
      } finally {
        if (copyJob.current === job) {
          copyJob.current = null
          setCopying(false)
        }
      }
    })()
  })

  useEffect(() => {
    const explorer = explorerRef.current
    if (!explorer || !acceptsExternalFiles) return
    const unregister = registerExplorerDropTarget(explorer, {
      over: (hit) => { if (!copyJob.current) setExternalDropDir(dropDirAt(hit).dir) },
      leave: () => setExternalDropDir(null),
      drop: (hit, paths) => copyDroppedFiles(hit, paths)
    })
    return () => {
      copyJob.current?.cancel?.()
      copyJob.current = null
      setCopyConflict(null)
      setCopying(false)
      unregister()
    }
  }, [acceptsExternalFiles])

  function movePaths(dragged: string[], dir: string) {
    const paths = dragged.filter((p) => parentDir(p) !== dir && !isWithin(dir, p))
    if (paths.length === 0) return
    void run(async () => {
      const moves: [string, string][] = []
      try {
        for (const from of paths) {
          const to = joinPath(dir, baseName(from))
          await harnessRequest(HARNESS_METHODS.fsRename, { workspaceId, from, to })
          moves.push([from, to])
        }
      } finally {
        if (moves.length > 0) await afterMove(moves)
      }
    })
  }

  const treeDropRef = filePathDrag.useDropTarget({
    accepts: (drag) => drag.workspaceId === workspaceId,
    over: (_drag, { hit }) => {
      const { dir, hoverDir } = dropDirAt(hit)
      setDropDir(dir)
      if (hoverDir === dragExpand.current?.dir) return
      clearDragExpand()
      if (hoverDir && !expanded.has(hoverDir)) {
        dragExpand.current = { dir: hoverDir, timer: setTimeout(() => expand([hoverDir]), DRAG_EXPAND_MS) }
      }
    },
    leave: () => {
      setDropDir(null)
      clearDragExpand()
    },
    drop: (drag, { hit }) => movePaths(drag.paths, dropDirAt(hit).dir)
  })
  const setTree = useCallback(
    (element: HTMLDivElement | null) => {
      treeRef.current = element
      treeDropRef(element)
    },
    [treeDropRef]
  )

  function beginRowDrag(event: React.PointerEvent<HTMLElement>, entry: FileEntry) {
    const paths = selectionFor(entry)
    filePathDrag.begin(event, {
      payload: () => {
        if (!selected.has(entry.path)) select(entry.path)
        const dirs = new Set(entries.filter((e) => e.kind === 'dir').map((e) => e.path))
        return { workspaceId, paths, files: paths.filter((p) => !dirs.has(p)) }
      },
      preview: (
        <DragChip
          icon={entry.kind === 'dir' ? <FolderIcon name={entry.path} className="size-3.5" /> : <FileIcon name={entry.path} className="size-3.5" />}
          label={paths.length > 1 ? t('{n} items', { n: paths.length }) : entry.name}
        />
      )
    })
  }

  function statusFor(entry: FileEntry): { letter: string | null; color: string | null; dot: boolean } {
    const own = changes.get(entry.path)
    if (own) return { letter: GIT_STATUS_LETTER[own.status] ?? null, color: GIT_STATUS_COLOR[own.status] ?? null, dot: false }
    if (entry.kind !== 'dir') return { letter: null, color: null, dot: false }
    const prefix = `${entry.path}/`
    for (const [path, change] of changes) {
      // A folder takes the colour of the first change beneath it, as editors decorate collapsed trees.
      if (path.startsWith(prefix)) return { letter: null, color: GIT_STATUS_COLOR[change.status] ?? null, dot: true }
    }
    return { letter: null, color: null, dot: false }
  }

  const rootState = children['']
  const dropLabel = externalDropDir === null ? undefined : t('Copy files to {folder}', { folder: baseName(externalDropDir) || rootName })
  return (
    <div
      ref={explorerRef}
      data-file-explorer-drop=""
      className="flex min-h-0 flex-1 flex-col"
    >
      <span className="sr-only" role="status">{dropLabel}</span>
      <div className="flex h-8 min-h-8 shrink-0 items-center gap-2 border-b border-border px-2">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={rootName}>
          {rootName}
        </span>
        <ToolbarButton label={t('Collapse All')} disabled={expanded.size <= 1} onClick={() => setExpanded(new Set(['']))}>
          <ListCollapse className="size-3" />
        </ToolbarButton>
        <ToolbarButton
          label={t('Refresh Explorer')}
          onClick={() => {
            setRefreshing(true)
            void reloadOpen().finally(() => setRefreshing(false))
          }}
        >
          {refreshing || copying ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
        </ToolbarButton>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t('More Explorer Actions')}
                >
                  <Ellipsis className="size-3" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {t('More Explorer Actions')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="min-w-[12rem]" onCloseAutoFocus={(e) => e.preventDefault()}>
            <DropdownMenuItem onSelect={() => startNew('file', '')}>
              <FilePlus />
              {t('New File')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => startNew('folder', '')}>
              <FolderPlus />
              {t('New Folder')}
            </DropdownMenuItem>
            {hostId && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => openWorkspaceIn('vscode', hostId, workspacePath)}>{t('Open in VS Code')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => openWorkspaceIn('explorer', hostId, workspacePath)}>{t('Open in File Manager')}</DropdownMenuItem>
                <OpenTerminalItem hostId={hostId} path={workspacePath} label={t('Open in Terminal')} icon={false} />
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {error && (
        <div role="alert" className="flex items-start gap-1 border-b border-border px-3 py-1.5 text-xs break-words text-destructive">
          <span className="min-w-0 flex-1 whitespace-pre-line">{error}</span>
          <button type="button" aria-label={t('Dismiss')} className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => setError(null)}>
            <X className="size-3" />
          </button>
        </div>
      )}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={setTree}
            role="tree"
            aria-multiselectable
            aria-busy={copying}
            data-file-explorer-tree=""
            title={externalDropDir === '' ? dropLabel : undefined}
            className={cn('scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-2', externalDropDir === '' && 'inset-ring-2 inset-ring-ring')}
            onKeyDown={onTreeKeyDown}
          >
            {rootState === 'loading' || rootState === undefined ? (
              <div className="flex items-center gap-1.5 px-3 py-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> {t('Loading…')}
              </div>
            ) : null}
            {rows.map((row) => {
              if (row.kind === 'input') {
                return <InlineInputRow key="inline-input" input={row.input} onSubmit={(v) => void submitInline(v)} onCancel={() => setInline(null)} />
              }
              if (row.kind === 'error') {
                return (
                  <div key="root-error" className="px-3 py-1 text-xs text-destructive">
                    {row.message}
                  </div>
                )
              }
              const { entry, depth } = row
              const dirState = children[entry.path]
              const status = statusFor(entry)
              const loadError = expanded.has(entry.path) && dirState && typeof dirState === 'object' && 'error' in dirState ? dirState.error : null
              return (
                <FileExplorerRow
                  key={entry.path}
                  entry={entry}
                  depth={depth}
                  isExpanded={expanded.has(entry.path)}
                  isLoading={dirState === 'loading'}
                  loadError={loadError}
                  isSelected={selected.has(entry.path)}
                  isDropTarget={dropDir !== null && dropDir !== '' && isWithin(entry.path, dropDir)}
                  externalDropLabel={entry.kind === 'dir' && externalDropDir === entry.path ? dropLabel : undefined}
                  statusLetter={status.letter}
                  statusColor={status.color}
                  dotOnly={status.dot}
                  selectionSize={selected.has(entry.path) ? selected.size : 1}
                  actions={actionsFor(entry)}
                  onClick={(event) => onRowClick(entry, event)}
                  onDoubleClick={() => onRowDoubleClick(entry)}
                  onContextMenu={() => !selected.has(entry.path) && select(entry.path)}
                  onDragPointerDown={(event) => beginRowDrag(event, entry)}
                />
              )
            })}
            {Array.isArray(rootState) && rootState.length === 0 && !inline && (
              <div className="px-3 py-2 text-xs text-muted-foreground">{t('This folder is empty')}</div>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
          <ContextMenuItem onSelect={() => startNew('file', '')}>
            <FilePlus />
            {t('New File')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => startNew('folder', '')}>
            <FolderPlus />
            {t('New Folder')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <OverwriteDropDialog conflict={copyConflict} />
      <PermanentDeleteDialog
        pending={pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          const paths = pendingDelete?.paths ?? []
          setPendingDelete(null)
          void remove(paths, true)
        }}
      />
    </div>
  )
}

function ToolbarButton({
  label,
  disabled,
  onClick,
  children
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          aria-label={label}
          aria-disabled={disabled}
          // Native disabled buttons suppress Radix tooltips in Chromium.
          onClick={(event) => (disabled ? event.preventDefault() : onClick())}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function copyErrorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'key' in e && typeof e.key === 'string') {
    const { key, name, reason } = e as CopyError
    return t(key, { name, reason: reason === undefined ? undefined : t(reason) })
  }
  return t('Could not copy dropped files: {reason}', { reason: t(message(e)) })
}

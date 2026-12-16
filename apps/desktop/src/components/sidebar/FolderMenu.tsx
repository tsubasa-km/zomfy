import type { ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  AppWindow,
  Code2,
  Copy,
  ExternalLink,
  FolderOpen,
  GitFork,
  Mail,
  MailOpen,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Settings2,
  SquareTerminal,
  Trash2,
  Unlink
} from 'lucide-react'
import {
  HARNESS_METHODS,
  FOLDER_STATUSES,
  type Folder,
  type FolderPatch,
  type FolderStatusId
} from '@zomfy/protocol'
import { closeTerminal, harnessRequest } from '@/daemon-connection'
import { getState, markSeen, useStore } from '@/session-store'
import { type HostAddress, isSshHost, LOCAL_HOST } from '@/daemon/hosts'
import { threadsInFolder, cancelTurn } from '@/features/threads'
import { WINDOW_ROLE } from '@/lib/window-role'
import { canOpenInNewWindow, openSidebarItemInNewWindow } from '@/lib/windows'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { FolderStatusIcon } from './FolderStatusIcon'
import { t } from '@/i18n/i18n'

// Items and order follow Orca's WorktreeContextMenuView: Update, status, Open in, Copy Path,
// Copy Worktree Name, Pin, Mark Read/Unread, Sleep, Delete.

/** `shell` is one of the local daemon's shell ids, for a terminal; none is the terminal app's default. */
export function openFolderIn(target: 'vscode' | 'explorer' | 'terminal' | 'reveal' | 'default', hostId: HostAddress, path: string, shell?: string): void {
  void invoke('open_folder_in', { target, host: hostId, path, shell: shell ?? null }).catch((e: unknown) => window.alert(String(e)))
}

/**
 * Opening the folder in an outside terminal. On this machine, with more than one shell, hovering it lists
 * them (open_in.rs runs the pick in Windows Terminal); WSL and SSH terminals run the host's login shell.
 */
export function OpenTerminalItem({ hostId, path, label, icon = true }: { hostId: HostAddress; path: string; label: string; icon?: boolean }) {
  const shells = useStore((s) => s.hosts[hostId]?.shells) ?? []
  const glyph = icon ? <SquareTerminal className="size-3.5" /> : null
  if (hostId !== LOCAL_HOST || shells.length < 2) {
    return (
      <DropdownMenuItem onSelect={() => openFolderIn('terminal', hostId, path)}>
        {glyph}
        {label}
      </DropdownMenuItem>
    )
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-open-terminal>
        {glyph}
        {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuItem data-open-terminal-shell="default" onSelect={() => openFolderIn('terminal', hostId, path)}>
          {t('Windows Terminal default')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {shells.map((shell) => (
          <DropdownMenuItem key={shell.id} data-open-terminal-shell={shell.id} onSelect={() => openFolderIn('terminal', hostId, path, shell.id)}>
            {t(shell.label)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function OpenInSubmenu({ hostId, path }: { hostId: HostAddress; path: string }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <ExternalLink className="size-3.5" />
        {t('Open in')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuItem onSelect={() => openFolderIn('vscode', hostId, path)}>
          <Code2 className="size-3.5" />
          VS Code
        </DropdownMenuItem>
        {/* No local file manager can show an SSH host's folders; VS Code Remote-SSH can. */}
        {!isSshHost(hostId) && (
          <DropdownMenuItem onSelect={() => openFolderIn('explorer', hostId, path)}>
            <FolderOpen className="size-3.5" />
            {t('File Explorer')}
          </DropdownMenuItem>
        )}
        <OpenTerminalItem hostId={hostId} path={path} label={t('Terminal')} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function updateFolder(folderId: string, patch: FolderPatch): Promise<unknown> {
  return harnessRequest(HARNESS_METHODS.folderUpdate, { folderId, patch }).catch((e: unknown) =>
    window.alert(e instanceof Error ? e.message : String(e))
  )
}

const update = (folderId: string, patch: FolderPatch) => void updateFolder(folderId, patch)

/** Mark Read also clears the window's per-session unread marks. */
export function markFolderRead(folderId: string, read: boolean): void {
  update(folderId, { unread: !read })
  if (read) for (const s of threadsInFolder(folderId)) markSeen(s.id)
}

/** Stops what runs in a workspace (agent turns, shells) without deleting anything, like Orca's sleep. */
export function sleepFolder(folderId: string): void {
  const state = getState()
  for (const s of threadsInFolder(folderId)) if (s.status !== 'idle') cancelTurn(s.id)
  for (const t of state.terminals) if (t.folderId === folderId) closeTerminal(t.id)
}

export function FolderMenuItems({
  folder: folder,
  hostId,
  unread,
  onUpdate,
  onDelete,
  onNewChild
}: {
  folder: Folder
  hostId: HostAddress
  unread: boolean
  onUpdate: () => void
  onDelete: () => void
  onNewChild?: () => void
}) {
  return (
    <>
      <DropdownMenuLabel className="px-2 py-1 text-[11px] font-medium text-muted-foreground">{t('Folder')}</DropdownMenuLabel>
      <DropdownMenuItem data-workspace-action="update" onSelect={onUpdate}>
        <Pencil className="size-3.5" />
        {t('Update')}
      </DropdownMenuItem>
      {WINDOW_ROLE === 'main' && (
        <>
          {canOpenInNewWindow() && (
            <DropdownMenuItem
              data-workspace-action="open-window"
              onSelect={() => openSidebarItemInNewWindow({ kind: 'workspace', id: folder.id, hostId })}
            >
              <AppWindow className="size-3.5" />
              {t('Open in New Window')}
            </DropdownMenuItem>
          )}
        </>
      )}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-workspace-action="status">
          <FolderStatusIcon status={folder.status} />
          {t('Status')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          {FOLDER_STATUSES.map((s) => (
            <DropdownMenuItem
              key={s.id}
              data-workspace-status={s.id}
              onSelect={() => update(folder.id, { status: s.id as FolderStatusId })}
            >
              <FolderStatusIcon status={s.id} />
              {t(s.label)}
              {folder.status === s.id && <span className="ml-auto text-xs text-muted-foreground">✓</span>}
            </DropdownMenuItem>
          ))}
          {folder.status && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => update(folder.id, { status: null })}>{t('Clear status')}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      {onNewChild && (
        <DropdownMenuItem data-workspace-action="new-child" onSelect={onNewChild}>
          <GitFork className="size-3.5" />
          {t('New Child Worktree…')}
        </DropdownMenuItem>
      )}
      {folder.parentFolderId && (
        <DropdownMenuItem
          data-workspace-action="detach"
          onSelect={() => update(folder.id, { parentFolderId: null })}
        >
          <Unlink className="size-3.5" />
          {t('Detach from Parent')}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <OpenInSubmenu hostId={hostId} path={folder.path} />
      <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(folder.path)}>
        <Copy className="size-3.5" />
        {t('Copy Path')}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(folder.branch ?? folder.name)}>
        <Copy className="size-3.5" />
        {t('Copy Worktree Name')}
      </DropdownMenuItem>
      <DropdownMenuItem data-workspace-action="pin" onSelect={() => update(folder.id, { pinned: !folder.pinned })}>
        {folder.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
        {folder.pinned ? t('Unpin') : t('Pin')}
      </DropdownMenuItem>
      <DropdownMenuItem
        data-workspace-action="read"
        onSelect={() => markFolderRead(folder.id, unread)}
      >
        {unread ? <MailOpen className="size-3.5" /> : <Mail className="size-3.5" />}
        {unread ? t('Mark Read') : t('Mark Unread')}
      </DropdownMenuItem>
      <DropdownMenuItem data-workspace-action="sleep" onSelect={() => sleepFolder(folder.id)}>
        <Moon className="size-3.5" />
        {t('Sleep')}
      </DropdownMenuItem>
      {!folder.isPrimary && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem data-workspace-action="delete" variant="destructive" onSelect={onDelete}>
            <Trash2 className="size-3.5" />
            {folder.branch ? t('Delete Worktree') : t('Remove Folder from the List')}
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}

/**
 * A project's own actions (docs/specs/projects-across-hosts.md): no worktree operations, which are
 * Zomfy's and its agents'. `extra` sits after Project Settings.
 */
export function ProjectMenuItems({
  hostId,
  path,
  onSettings,
  onRemove,
  extra
}: {
  hostId: HostAddress
  path: string
  onSettings: () => void
  onRemove: () => void
  extra?: ReactNode
}) {
  return (
    <>
      <DropdownMenuItem data-project-action="settings" onSelect={onSettings}>
        <Settings2 className="size-3.5" />
        {t('Project Settings…')}
      </DropdownMenuItem>
      {extra}
      <DropdownMenuSeparator />
      <OpenInSubmenu hostId={hostId} path={path} />
      <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(path)}>
        <Copy className="size-3.5" />
        {t('Copy Path')}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem data-project-action="remove" variant="destructive" onSelect={onRemove}>
        <Trash2 className="size-3.5" />
        {t('Remove Project')}
      </DropdownMenuItem>
    </>
  )
}

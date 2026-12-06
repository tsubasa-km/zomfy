import { CornerDownLeft, FolderGit2, PanelBottomClose, PanelRightClose, Terminal } from 'lucide-react'
import { allFolders, floatingFolderId, setDashboardOpen, useStore } from '@/session-store'
import { selectFolder } from '@/app/thread-navigation'
import { isThreadInFolder, useThreads, folderStatus, type ThreadRecord } from '@/features/threads'
import { closeSettings, setCommandPalette, useAppOverlays } from '@/stores/app-overlay-store'
import { keybindingDefinitions } from '@/keybindings/keybinding-definitions'
import { effectiveBindings, hasCommandHandler, runCommand, useCommandRegistryVersion } from '@/keybindings/keybinding-registry'
import { formatChord } from '@/keybindings/keybinding-chords'
import { useSetting } from '@/stores/settings-store'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { AgentStateDot } from '@/components/AgentStateDot'
import { canSplitActiveChat, splitActiveChat } from '@/components/tab-layout/pane-split-commands'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { t } from '@/i18n/i18n'
import { useFrontTab } from '@/lib/front-tab'

// Ctrl/Cmd+Shift+P and Ctrl/Cmd+J: Orca's Cmd+J palette (switch workspace, quick actions) merged
// with a command list drawn from the keybinding registry, so every command shows its shortcut.

const NO_SESSIONS: ThreadRecord[] = []

export function CommandPalette() {
  const open = useAppOverlays((s) => s.commandPalette)
  const foldersOnly = useAppOverlays((s) => s.commandPaletteMode === 'workspaces')
  useCommandRegistryVersion()
  const overrides = useSetting('keybindings')
  const hosts = useStore((s) => s.hosts)
  // Read only while the palette is open: closed, a chat streaming or another chat brought to the
  // front has nothing here to redraw.
  const sessions = useThreads((threads) => (open ? threads : NO_SESSIONS))
  const front = useFrontTab()
  const frontFolder = open ? front.folderId : null
  const floating = useStore((s) => floatingFolderId(s))
  const folders = allFolders({ hosts }).filter((w) => w.id !== floating)
  const commands = keybindingDefinitions().filter((d) => !d.hideInPalette && hasCommandHandler(d.id))
  const hostCount = Object.keys(hosts).length

  const close = () => setCommandPalette(false)
  // Orca's Cmd+J quick actions (native-chat-split-quick-actions.ts), offered while the active chat can move.
  const chatSplit = open && !foldersOnly && canSplitActiveChat()

  return (
    <CommandDialog
      open={open}
      onOpenChange={setCommandPalette}
      title={t('Command Palette')}
      description={t('Run a command or switch folder')}
      onCloseAutoFocus={(e) => e.preventDefault()}
      commandProps={{ loop: true }}
    >
      <CommandInput
        placeholder={foldersOnly ? t('Search folders...') : t('Type a command or folder name...')}
        className="!h-9 !py-2"
      />
      <CommandList className="max-h-[420px] p-2" data-command-palette-list>
        <CommandEmpty>{foldersOnly ? t('No matching folders.') : t('No matching commands or folders.')}</CommandEmpty>
        {folders.length > 0 ? (
          <CommandGroup heading={t('Folders')}>
            {folders.map((folder) => {
              const name = folder.displayName ?? folder.name
              const status = folderStatus(sessions.filter((s) => isThreadInFolder(s, folder.id)))
              const host = hosts[folder.hostId]?.label
              return (
                <CommandItem
                  key={folder.id}
                  value={`workspace ${folder.id} ${name} ${folder.branch ?? ''} ${host ?? ''}`}
                  onSelect={() => {
                    selectFolder(folder.id)
                    setDashboardOpen(false)
                    closeSettings()
                    close()
                  }}
                  className="!py-1.5"
                >
                  <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{name}</span>
                  {folder.branch && folder.branch !== name ? (
                    <span className="min-w-0 truncate text-xs text-muted-foreground">{folder.branch}</span>
                  ) : null}
                  {hostCount > 1 && host ? <span className="shrink-0 text-[11px] text-muted-foreground">{host}</span> : null}
                  <span className="ml-auto flex shrink-0 items-center gap-2">
                    {status !== 'none' ? <AgentStateDot state={status === 'needs-you' ? 'permission' : status === 'working' ? 'working' : status === 'error' ? 'failed' : 'idle'} /> : null}
                    {folder.id === frontFolder ? <CornerDownLeft className="size-3 text-muted-foreground" /> : null}
                  </span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        ) : null}
        {chatSplit ? (
          <CommandGroup heading={t('Quick Actions')}>
            {([
              { direction: 'right', title: 'Split Thread Right', description: 'Open the active thread in a new pane to the right.', icon: PanelRightClose },
              { direction: 'down', title: 'Split Thread Down', description: 'Open the active thread in a new pane below.', icon: PanelBottomClose }
            ] as const).map(({ direction, title, description, icon: Icon }) => (
              <CommandItem
                key={direction}
                value={`quick split-chat-${direction} ${title} move chat ${direction} chat pane`}
                onSelect={() => {
                  close()
                  requestAnimationFrame(() => splitActiveChat(direction))
                }}
                className="!py-1.5"
                data-quick-action={`split-chat-${direction}`}
              >
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{t(title)}</span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">{t(description)}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {foldersOnly ? null : (
          <CommandGroup heading={t('Commands')}>
            {commands.map((definition) => {
              const first = effectiveBindings(definition, overrides)[0]
              return (
                <CommandItem
                  key={definition.id}
                  value={`command ${definition.id} ${definition.title} ${t(definition.title)} ${definition.group} ${(definition.keywords ?? []).join(' ')}`}
                  onSelect={() => {
                    close()
                    // After the dialog closes, so focus-sensitive commands see the app, not the palette.
                    requestAnimationFrame(() => runCommand(definition.id))
                  }}
                  className="!py-1.5"
                >
                  <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{t(definition.title)}</span>
                  {first ? <ShortcutKeyCombo keys={formatChord(first)} className="ml-auto shrink-0" /> : null}
                </CommandItem>
              )
            })}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  )
}

import { AppWindow, Copy, ExternalLink } from 'lucide-react'
import { ContextMenuItem, ContextMenuShortcut } from '@/components/ui/context-menu'
import { REVEAL_LABEL } from '@/components/right-sidebar/explorer-paths'
import { t } from '@/i18n/i18n'

// The file tree's path items, shared with the menu of a path in a chat (docs/specs/path-link-menu.md)
// so both say and show the same. Shortcuts are passed only where they work (the file tree).

export function CopyPathItem({ onSelect, many = false, shortcut }: { onSelect: () => void; many?: boolean; shortcut?: string }) {
  return (
    <ContextMenuItem data-path-action="copy-path" onSelect={onSelect}>
      <Copy />
      {many ? t('Copy Paths') : t('Copy Path')}
      {shortcut ? <ContextMenuShortcut>{shortcut}</ContextMenuShortcut> : null}
    </ContextMenuItem>
  )
}

export function CopyRelativePathItem({ onSelect, many = false, shortcut }: { onSelect: () => void; many?: boolean; shortcut?: string }) {
  return (
    <ContextMenuItem data-path-action="copy-relative-path" onSelect={onSelect}>
      <Copy />
      {many ? t('Copy Relative Paths') : t('Copy Relative Path')}
      {shortcut ? <ContextMenuShortcut>{shortcut}</ContextMenuShortcut> : null}
    </ContextMenuItem>
  )
}

export function OpenWithDefaultAppItem({ onSelect }: { onSelect: () => void }) {
  return (
    <ContextMenuItem data-path-action="open-default" data-explorer-action="open-default" onSelect={onSelect}>
      <AppWindow />
      {t('Open with Default App')}
    </ContextMenuItem>
  )
}

export function RevealItem({ onSelect }: { onSelect: () => void }) {
  return (
    <ContextMenuItem data-path-action="reveal" onSelect={onSelect}>
      <ExternalLink />
      {REVEAL_LABEL}
    </ContextMenuItem>
  )
}

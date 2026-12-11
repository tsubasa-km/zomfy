import { Pin, PinOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toggleNewTabPin } from './new-tab-items'
import { t } from '@/i18n/i18n'

// The pin at the end of a "+" quick pick row (NewTabMenu.tsx, docs/specs/new-tab-menu-and-pins.md).

/** A pin button that does not run the row it sits in. */
export function PinButton({ id, pinned, label, shown }: { id: string; pinned: boolean; label: string; shown: boolean }) {
  const name = pinned ? t('Unpin {label}', { label }) : t('Pin {label} to the tab bar', { label })
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={name}
      title={name}
      data-new-tab-pin={id}
      data-pinned={pinned ? 'true' : 'false'}
      className={cn(
        'group/pin ml-auto flex size-5 shrink-0 items-center justify-center rounded-sm hover:bg-background/60 hover:text-foreground',
        pinned ? 'text-foreground' : 'text-muted-foreground',
        // Shown on the highlighted row; a pinned row keeps its pin in view.
        !pinned && !shown && 'opacity-0 group-hover/new-tab:opacity-100'
      )}
      onPointerDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        toggleNewTabPin(id)
      }}
    >
      {/* Pinned shows a filled pin; hovering it shows what pressing does. */}
      {pinned ? (
        <>
          <Pin className="size-3.5 group-hover/pin:hidden" fill="currentColor" />
          <PinOff className="hidden size-3.5 group-hover/pin:block" />
        </>
      ) : (
        <Pin className="size-3.5" />
      )}
    </button>
  )
}

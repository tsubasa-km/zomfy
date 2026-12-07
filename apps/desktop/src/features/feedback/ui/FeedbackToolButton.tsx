import type { ReactNode } from 'react'

/**
 * A button of the feedback toolbar, styled by the overlay (`zf-tool`): an icon, its name as the
 * tooltip and accessible name, filled while `active`. The toolbar's actions (Send, and the issue
 * composer's Issues) use it so they look alike.
 */
export function FeedbackToolButton({ label, active, disabled, phase, onClick, children }: { label: string; active?: boolean; disabled?: boolean; phase?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} data-phase={phase} onClick={onClick} className={phase ? 'zf-tool zf-send' : 'zf-tool'}>
      {children}
    </button>
  )
}

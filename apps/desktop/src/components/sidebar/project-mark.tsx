import type { ReactNode } from 'react'
import { AgentStateDot } from '@/components/AgentStateDot'
import { projectColor, projectInitials } from '@/components/sidebar/ChatCard'
import { mostPressing, type ChatNode } from '@/lib/chat-list'
import { turnPhaseDot, turnPhaseLabel } from '@/lib/turn-phase'
import { cn } from '@/lib/utils'


/** The project's colour, with its initials, as the rows of that project used to carry it. */
export function ProjectBadge({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className={cn('flex h-4 w-[18px] shrink-0 items-center justify-center rounded-[4px] text-[8.5px] leading-none font-bold tracking-tight', projectColor(name))}
    >
      {projectInitials(name)}
    </span>
  )
}

/**
 * Where a card's badge sits: a folded card shows there the mark of its most pressing chat
 * (docs/specs/threads-under-projects.md), the badge otherwise.
 */
export function ProjectMark({ nodes, children }: { nodes: ChatNode[]; children: ReactNode }) {
  const top = mostPressing(nodes)
  const dot = top ? turnPhaseDot(top.phase, top.status) : null
  if (!top || !dot) return <>{children}</>
  return (
    <span className="flex h-4 w-[18px] shrink-0 items-center justify-center" data-project-phase={top.phase}>
      <AgentStateDot state={dot} size="md" title={turnPhaseLabel(top.phase, top.status)} />
    </span>
  )
}

import { useState, type ReactNode } from 'react'
import { AgentStateDot } from '@/components/AgentStateDot'
import { useProjectIcon } from '@/features/project-icons'
import type { ProjectRef } from '@/features/projects'
import { mostPressing, type ChatNode } from '@/lib/chat-list'
import { turnPhaseDot, turnPhaseLabel } from '@/lib/turn-phase'
import { cn } from '@/lib/utils'

// Literal class names, so Tailwind keeps them.
const BADGE_COLORS = [
  'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300'
]

/** Two letters for a project: its first two words' initials, else its first two letters. */
function projectInitials(name: string): string {
  const words = name.split(/[\s\-_./]+/).filter(Boolean)
  const letters = words.length >= 2 ? [Array.from(words[0]!)[0], Array.from(words[1]!)[0]] : Array.from(words[0] ?? '').slice(0, 2)
  return letters.join('').toUpperCase()
}

/** The same project gets the same colour on every row. */
export function projectColor(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) | 0
  return BADGE_COLORS[Math.abs(hash) % BADGE_COLORS.length]!
}

/** The project's colour, with its initials. */
export function InitialsMark({ name, muted = false }: { name: string; muted?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('flex h-4 w-[18px] shrink-0 items-center justify-center rounded-[4px] text-[8.5px] leading-none font-bold tracking-tight', muted ? 'bg-muted text-muted-foreground/80' : projectColor(name))}
    >
      {projectInitials(name)}
    </span>
  )
}

/** The project's mark: its own icon (docs/specs/project-icons.md), else its colour and initials. */
export function ProjectBadge({ name, project, muted = false }: { name: string; project: ProjectRef | null; muted?: boolean }) {
  const icon = useProjectIcon(project)
  const [broken, setBroken] = useState<string | null>(null)
  if (!icon || broken === icon) return <InitialsMark name={name} muted={muted} />
  return (
    <span aria-hidden data-project-icon className="flex h-4 w-[18px] shrink-0 items-center justify-center">
      {/* Drawn for a light page: a white tile keeps dark ones readable in the dark theme. */}
      <img src={icon} alt="" draggable={false} onError={() => setBroken(icon)} className={cn('size-4 rounded-[4px] bg-white object-contain', muted && 'opacity-60 grayscale')} />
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

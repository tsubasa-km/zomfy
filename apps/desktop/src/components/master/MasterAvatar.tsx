import type { Master } from '@zomfy/protocol'
import { type MasterActivity } from '@/lib/master-threads'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The Master's picture: an image URL, a short text (an emoji), or its initial on a colour from its name.

const COLOURS = ['bg-sky-600', 'bg-emerald-600', 'bg-violet-600', 'bg-amber-600', 'bg-rose-600', 'bg-teal-600']

function colourOf(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return COLOURS[Math.abs(hash) % COLOURS.length]!
}

export function MasterAvatar({ master, size = 20, className }: { master: Pick<Master, 'name' | 'avatar'>; size?: number; className?: string }) {
  const avatar = master.avatar?.trim() ?? ''
  const style = { width: size, height: size, fontSize: Math.round(size * 0.55) }
  if (/^(https?:|data:image\/)/.test(avatar)) {
    return <img src={avatar} alt="" style={style} className={cn('shrink-0 rounded-full object-cover', className)} data-master-avatar />
  }
  const text = avatar ? [...avatar].slice(0, 2).join('') : (master.name.trim()[0] ?? '?').toUpperCase()
  return (
    <span
      style={style}
      data-master-avatar
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full leading-none font-semibold select-none',
        avatar ? 'bg-muted' : `${colourOf(master.name)} text-white`,
        className
      )}
      aria-hidden
    >
      {text}
    </span>
  )
}

const DOT: Record<MasterActivity, string> = {
  running: 'bg-yellow-500',
  waiting: 'bg-agent-question',
  paused: 'bg-muted-foreground/50',
  idle: ''
}

export function masterActivityLabel(activity: MasterActivity): string {
  switch (activity) {
    case 'running':
      return t('Running')
    case 'waiting':
      return t('Waiting on you')
    case 'paused':
      return t('Paused')
    default:
      return ''
  }
}

/** The dot beside the Master: running, waiting on you, or paused; nothing when idle. */
export function MasterActivityDot({ activity, className }: { activity: MasterActivity; className?: string }) {
  if (activity === 'idle') return null
  return (
    <span
      className={cn('inline-block size-2 shrink-0 rounded-full', DOT[activity], className)}
      title={masterActivityLabel(activity)}
      aria-label={masterActivityLabel(activity)}
      data-master-activity={activity}
    />
  )
}

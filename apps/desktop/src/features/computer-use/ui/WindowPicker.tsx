import { useEffect, useState } from 'react'
import { Loader2, Minimize2, Monitor } from 'lucide-react'
import { toast } from 'sonner'
import type { ComputerUsePick, ComputerUseWindow } from '@zomfy/protocol'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { requestChatOn, requestPick, requestThumbnail, requestWindows } from '../api/computer-use'
import type { ChatComputerUseView } from '../model/selectors'

// The window picker (docs/specs/computer-use.md, "Picking the target window" and "The whole screen"):
// the whole screen first, then the host's windows as live thumbnails, minimized ones dimmed; one click
// makes it what the chat acts in (and, in a project that asks, turns computer use on for the chat).

export function WindowPicker({ open, onOpenChange, sessionId, view }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: string
  view: ChatComputerUseView
}) {
  const [windows, setWindows] = useState<ComputerUseWindow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setWindows(null)
    setError(null)
    void requestWindows(view.hostId).then(setWindows, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [open, view.hostId])

  const target = view.chat.target ?? null
  const whole = view.chat.wholeScreen === true
  const pick = async (chosen: ComputerUsePick) => {
    try {
      if (chosen && view.mode === 'ask' && !view.chat.on) await requestChatOn(view.hostId, sessionId, true)
      await requestPick(view.hostId, sessionId, chosen)
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }
  const setOn = (on: boolean) => void requestChatOn(view.hostId, sessionId, on).catch(() => toast.error(t("Couldn't save the setting")))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" data-computer-use-picker>
        <div className="flex items-center gap-3 pr-8">
          <Monitor className="size-4 text-muted-foreground" aria-hidden="true" />
          <DialogTitle className="flex-1 text-sm font-medium">{t('Computer use')}</DialogTitle>
          {view.mode === 'ask' && <Switch checked={view.chat.on === true} onCheckedChange={setOn} aria-label={t('Computer use in this chat')} data-computer-use-chat-switch />}
        </div>
        <div className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-3" role="list">
          <WholeScreenCard picked={whole} onPick={() => void pick(whole ? null : 'whole-screen')} />
          {error ? (
            <p role="listitem" className="self-center text-sm break-words text-destructive">{error}</p>
          ) : windows === null ? (
            <div className="flex items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>
          ) : windows.length === 0 ? (
            <p role="listitem" className="self-center text-center text-sm text-muted-foreground">{t('No windows')}</p>
          ) : (
            windows.map((w) => (
              <WindowCard key={w.windowId} hostId={view.hostId} window={w} picked={target?.windowId === w.windowId} onPick={() => void pick({ pid: w.pid, windowId: w.windowId })} />
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

const CARD = 'group flex min-w-0 flex-col overflow-hidden rounded-md border bg-card text-left transition-colors hover:border-foreground/40'
const cardEdge = (picked: boolean) => (picked ? 'border-sky-500 ring-2 ring-sky-500/40' : 'border-border')

/** A drawing of a screen with windows on it, never a picture of the person's. Clicked again, it is given back. */
function WholeScreenCard({ picked, onPick }: { picked: boolean; onPick: () => void }) {
  return (
    <div role="listitem" className="flex min-w-0">
      <button type="button" onClick={onPick} aria-pressed={picked} data-computer-use-whole-screen data-picked={picked || undefined} className={cn(CARD, 'w-full', cardEdge(picked))}>
        <span className={cn('flex aspect-video items-center justify-center bg-muted', picked ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground')} aria-hidden="true">
          <span className="relative h-3/5 w-1/2 overflow-hidden rounded border-2 border-current bg-background">
            <span className="absolute top-[14%] left-[10%] h-[46%] w-[48%] rounded-[2px] border border-current bg-current/15" />
            <span className="absolute top-[32%] left-[42%] h-[46%] w-[48%] rounded-[2px] border border-current bg-current/40" />
            <span className="absolute inset-x-0 bottom-0 h-[10%] bg-current/60" />
          </span>
        </span>
        <span className="truncate px-2 py-1.5 text-xs text-foreground">{t('Whole screen')}</span>
      </button>
    </div>
  )
}

function WindowCard({ hostId, window, picked, onPick }: { hostId: string; window: ComputerUseWindow; picked: boolean; onPick: () => void }) {
  const [png, setPng] = useState<string | null | undefined>(window.minimized ? null : undefined)
  useEffect(() => {
    if (window.minimized) return
    let live = true
    void requestThumbnail(hostId, window).then((data) => live && setPng(data), () => live && setPng(null))
    return () => {
      live = false
    }
  }, [hostId, window.pid, window.windowId, window.minimized])
  return (
    <button
      type="button"
      role="listitem"
      onClick={onPick}
      title={`${window.app} · ${window.title}`}
      data-computer-use-window={window.windowId}
      data-picked={picked || undefined}
      className={cn(
        CARD,
        cardEdge(picked),
        window.minimized && 'opacity-60'
      )}
    >
      <span className="relative flex aspect-video items-center justify-center overflow-hidden bg-muted">
        {png ? (
          <img src={`data:image/png;base64,${png}`} alt="" className="absolute inset-0 size-full object-contain" />
        ) : png === undefined ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <Monitor className="size-6 text-muted-foreground/60" aria-hidden="true" />
        )}
        {window.minimized && <Minimize2 className="absolute top-1.5 right-1.5 size-3.5 text-muted-foreground" aria-label={t('Minimized')} />}
      </span>
      <span className="flex min-w-0 flex-col px-2 py-1.5 leading-tight">
        <span className="truncate text-xs text-foreground">{window.title || window.app}</span>
        <span className="truncate font-mono text-[10px] text-muted-foreground">{window.app}</span>
      </span>
    </button>
  )
}

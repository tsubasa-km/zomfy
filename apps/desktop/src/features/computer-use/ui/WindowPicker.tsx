import { useEffect, useState } from 'react'
import { Loader2, Minimize2, Monitor } from 'lucide-react'
import { toast } from 'sonner'
import type { ComputerUseWindow } from '@zomfy/protocol'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { requestChatOn, requestPick, requestThumbnail, requestWindows } from '../api/computer-use'
import type { ChatComputerUseView } from '../model/selectors'

// The window picker (docs/specs/computer-use.md, "Picking the target window"): the host's windows as
// live thumbnails, minimized ones dimmed; one click makes a window the chat's target (and, in a
// project that asks, turns computer use on for the chat).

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
  const pick = async (window: ComputerUseWindow) => {
    try {
      if (view.mode === 'ask' && !view.chat.on) await requestChatOn(view.hostId, sessionId, true)
      await requestPick(view.hostId, sessionId, window)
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
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : windows === null ? (
          <div className="flex h-40 items-center justify-center text-muted-foreground"><Loader2 className="size-5 animate-spin" /></div>
        ) : windows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t('No windows')}</p>
        ) : (
          <div className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-3" role="list">
            {windows.map((w) => (
              <WindowCard key={w.windowId} hostId={view.hostId} window={w} picked={target?.windowId === w.windowId} onPick={() => void pick(w)} />
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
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
        'group flex min-w-0 flex-col overflow-hidden rounded-md border bg-card text-left transition-colors hover:border-foreground/40',
        picked ? 'border-sky-500 ring-2 ring-sky-500/40' : 'border-border',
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

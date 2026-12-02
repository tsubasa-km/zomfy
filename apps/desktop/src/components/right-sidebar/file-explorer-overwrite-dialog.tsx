import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { t } from '@/i18n/i18n'

export interface DropConflict {
  folder: string
  names: string[]
  decide: (overwrite: boolean) => void
}

export function OverwriteDropDialog({ conflict }: { conflict: DropConflict | null }) {
  if (!conflict) return null
  const { names, folder, decide } = conflict
  return (
    <Dialog open onOpenChange={(open) => !open && decide(false)}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {names.length === 1 ? t('Overwrite existing file?') : t('Overwrite {n} existing files?', { n: names.length })}
          </DialogTitle>
          <DialogDescription className="break-words">{t('In {folder}', { folder })}</DialogDescription>
        </DialogHeader>
        <ul className="scrollbar-sleek max-h-[30vh] space-y-1 overflow-y-auto rounded-md border bg-muted/40 px-3 py-2 text-sm break-all">
          {names.map((name) => <li key={name}>{name}</li>)}
        </ul>
        <DialogFooter>
          <Button variant="outline" autoFocus onClick={() => decide(false)}>{t('Cancel Copy')}</Button>
          <Button variant="destructive" onClick={() => decide(true)}>{t('Overwrite')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

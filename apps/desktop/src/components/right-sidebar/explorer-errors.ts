import { t } from '@/i18n/i18n'

// What the file explorer says when something fails (components/right-sidebar/FileExplorer.tsx): an error's
// message, and a dropped file that could not be copied.

/** A file the host could not copy in: the message's key, the file's name and the reason, untranslated. */
export type CopyError = { key: string; name?: string; reason?: string }

export function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function copyErrorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'key' in e && typeof e.key === 'string') {
    const { key, name, reason } = e as CopyError
    return t(key, { name, reason: reason === undefined ? undefined : t(reason) })
  }
  return t('Could not copy dropped files: {reason}', { reason: t(message(e)) })
}

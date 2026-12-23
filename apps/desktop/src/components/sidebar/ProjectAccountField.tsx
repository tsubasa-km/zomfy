import { useState } from 'react'
import type { FolderInspection, HostingAccountRef } from '@zomfy/protocol'
import type { HostedProject } from '@/session-store'
import { HostingAccountField } from '@/components/sidebar/HostingAccountField'
import { PublishButton } from '@/components/sidebar/PublishButton'
import { PublishDialog } from '@/components/sidebar/PublishDialog'
import { Label } from '@/components/ui/label'
import { t } from '@/i18n/i18n'

/**
 * Project Settings' place for the project's remote: the account used for it, or, with no remote at
 * all, publishing to GitHub (docs/specs/projects-by-name.md).
 */
export function ProjectAccountField({
  project,
  inspection,
  value,
  onChange,
  onPublished,
  folderId,
  onLoginOpened
}: {
  project: HostedProject
  inspection: FolderInspection
  value: HostingAccountRef | null
  onChange: (account: HostingAccountRef | null) => void
  onPublished: () => void
  folderId?: string
  onLoginOpened: () => void
}) {
  const [publishing, setPublishing] = useState(false)
  if (!inspection.hasRemote) {
    return (
      <div className="flex items-end">
        <PublishButton onClick={() => setPublishing(true)} />
        {publishing && (
          <PublishDialog
            project={project}
            onClose={() => setPublishing(false)}
            onPublished={(published) => {
              onChange(published.hostingAccount ?? null)
              onPublished()
            }}
          />
        )}
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor="project-account" className="text-xs font-medium text-muted-foreground">
        {t('Account')}
      </Label>
      <HostingAccountField id="project-account" hostId={project.hostId} remote={inspection.remote} value={value} onChange={onChange} folderId={folderId} onLoginOpened={onLoginOpened} />
    </div>
  )
}

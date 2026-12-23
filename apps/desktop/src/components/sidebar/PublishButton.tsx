import { CloudUpload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n/i18n'

/** What stands where a git project's remote would, while it has none (docs/specs/projects-by-name.md). */
export function PublishButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} data-publish-to-github>
      <CloudUpload className="size-3.5" />
      {t('Publish to GitHub')}
    </Button>
  )
}

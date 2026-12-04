import type { Workspace } from '@zomfy/protocol'
import { workspaceLabel } from '@/components/sidebar/workspace-visibility'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { t } from '@/i18n/i18n'

// Fields of the new-workspace dialog (NewWorkspaceDialog.tsx).

/** The parent picker's value for "no parent". */
export const NO_PARENT = '__none__'
/** How the dialog labels its fields. */
export const fieldLabel = 'text-xs font-medium text-muted-foreground'

/** The workspace the new one is a child of: none, or one of the project's other workspaces. */
export function ParentWorkspaceField({ value, onChange, siblings }: { value: string; onChange: (id: string) => void; siblings: Workspace[] }) {
  return (
    <div className="space-y-1.5">
      <Label className={fieldLabel}>{t('Parent workspace')}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full" data-parent-select>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_PARENT}>{t('None')}</SelectItem>
          {siblings.map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {workspaceLabel(w)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

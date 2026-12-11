import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

const fieldLabel = 'text-xs font-medium text-muted-foreground'
const textareaClass =
  'min-h-16 w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-1.5 font-mono text-xs shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring dark:bg-input/30'

/** One of the project's scripts in Project Settings, after the one its .zomfy/scripts.yaml or orca.yaml has. */
export function ProjectHookField({
  id,
  label,
  hint,
  file,
  fileScript,
  value,
  onChange
}: {
  id: string
  label: string
  hint: string
  file: string | null
  fileScript?: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className={fieldLabel}>
        {label}
      </Label>
      {fileScript && (
        <div className="space-y-1">
          <p className="text-[11px] text-muted-foreground">{t('From {file}, runs first:', { file })}</p>
          <pre className="max-h-24 overflow-auto rounded-md border border-border/60 bg-muted/25 px-2 py-1.5 font-mono text-[11px] whitespace-pre-wrap">
            {fileScript}
          </pre>
        </div>
      )}
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={fileScript ? t('Additional local commands') : t('One command per line, e.g. pnpm install')}
        className={cn(textareaClass)}
      />
      <p className="text-[11px] text-muted-foreground">
        {hint} {t('On Windows the script runs with cmd unless it starts with #!, which runs it in Git Bash.')}
      </p>
    </div>
  )
}

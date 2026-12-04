import { useState } from 'react'
import type { ProjectThreadAgent, ProjectThreadDefaults } from '@zomfy/protocol'
import { AGENT_DEFAULTS, ThreadDefaultsFields, saveAgentDefaults, useProjectThreadCatalog } from '@/features/project-thread-defaults'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { hostLabel, useStore, type HostedProject } from '@/session-store'
import { t } from '@/i18n/i18n'

export type ClaudeChromeSetting = 'host' | 'on' | 'off'

export function ProjectClaudeChromeField({ value, onChange }: { value: ClaudeChromeSetting; onChange: (value: ClaudeChromeSetting) => void }) {
  return (
    <div className="space-y-1.5" data-project-claude-chrome={value}>
      <Label htmlFor="project-claude-chrome" className="text-xs font-medium text-muted-foreground">
        {t('Claude in Chrome')}
      </Label>
      <Select value={value} onValueChange={(next) => onChange(next as ClaudeChromeSetting)}>
        <SelectTrigger id="project-claude-chrome" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="host">{t('Use the host’s setting (Settings › Agents › Claude)')}</SelectItem>
          <SelectItem value="on">{t('On for this project')}</SelectItem>
          <SelectItem value="off">{t('Off for this project')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

export function ProjectThreadDefaultsEditor({ project, defaults, onChange }: {
  project: HostedProject
  defaults: ProjectThreadDefaults
  onChange: (value: ProjectThreadDefaults) => void
}) {
  const [agent, setAgent] = useState<ProjectThreadAgent>(() =>
    project.threadDefaults?.codex && !project.threadDefaults.claude ? 'codex' : 'claude'
  )
  const host = useStore((s) => s.hosts[project.hostId]?.label) ?? hostLabel(project.hostId)
  const options = defaults[agent] ?? AGENT_DEFAULTS
  const catalog = useProjectThreadCatalog(project.hostId, project.id, agent, options.model)
  return (
    <fieldset className="min-w-0 space-y-2 rounded-md border border-border px-3 pb-3 sm:col-span-2" data-project-thread-defaults>
      <legend className="px-1 text-xs font-medium text-muted-foreground">{t('New thread defaults')}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup type="single" size="xs" variant="segmented" value={agent}
          aria-label={t('Agent')} onValueChange={(value) => {
            if (value === 'claude' || value === 'codex') setAgent(value)
          }}>
          <ToggleGroupItem value="claude">Claude</ToggleGroupItem>
          <ToggleGroupItem value="codex">Codex</ToggleGroupItem>
        </ToggleGroup>
        <span className="truncate text-xs text-muted-foreground" title={t('Applies on {host}', { host })}>{host}</span>
      </div>
      <ThreadDefaultsFields options={options} catalog={catalog} onChange={(value) => onChange(saveAgentDefaults(defaults, agent, value))} />
    </fieldset>
  )
}

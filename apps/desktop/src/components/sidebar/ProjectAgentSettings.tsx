import { useState } from 'react'
import { Monitor } from 'lucide-react'
import type { ComputerUseProjectMode, ProjectPatch, ProjectThreadAgent, ProjectThreadDefaults } from '@zomfy/protocol'
import { AGENT_DEFAULTS, ThreadDefaultsFields, saveAgentDefaults, useProjectThreadCatalog } from '@/features/project-thread-defaults'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { hostLabel, useStore, type HostedProject } from '@/session-store'
import { t } from '@/i18n/i18n'

export type ClaudeChromeSetting = 'host' | 'on' | 'off'

/** What agents may do in the project, as Project Settings holds it until Save. */
export interface ProjectAgentForm {
  agentWorkflows: boolean
  agentSplitWork: boolean
  claudeChrome: ClaudeChromeSetting
  /** docs/specs/computer-use.md: off, each chat turns it on, or every chat has it. */
  computerUse: ComputerUseProjectMode
  computerUseAgentPick: boolean
  /** A git project's new threads get a worktree of their own (docs/specs/split-work.md). */
  newThreadWorktrees: boolean
}

export function projectAgentForm(project: HostedProject | null): ProjectAgentForm {
  return {
    agentWorkflows: project?.agentWorkflows !== false,
    agentSplitWork: project?.agentSplitWork !== false,
    newThreadWorktrees: project?.newThreadWorktrees !== false,
    claudeChrome: project?.claudeChrome === undefined ? 'host' : project.claudeChrome ? 'on' : 'off',
    computerUse: project?.computerUse ?? 'off',
    computerUseAgentPick: project?.computerUseAgentPick === true
  }
}

/** The project patch of the agent settings; where new threads start is a git project's only. */
export function projectAgentPatch(form: ProjectAgentForm, isGit: boolean): ProjectPatch {
  return {
    agentWorkflows: form.agentWorkflows,
    agentSplitWork: form.agentSplitWork,
    claudeChrome: form.claudeChrome === 'host' ? null : form.claudeChrome === 'on',
    computerUse: form.computerUse === 'off' ? null : form.computerUse,
    computerUseAgentPick: form.computerUse !== 'off' && form.computerUseAgentPick ? true : null,
    ...(isGit ? { newThreadWorktrees: form.newThreadWorktrees } : {})
  }
}

/** What agents may do on their own, Claude in Chrome, and computer use, in Project Settings' grid. */
export function ProjectAgentFields({ value, onChange, isGit, labelClassName }: {
  value: ProjectAgentForm
  onChange: (value: ProjectAgentForm) => void
  isGit: boolean
  labelClassName: string
}) {
  const set = (patch: Partial<ProjectAgentForm>) => onChange({ ...value, ...patch })
  return (
    <>
      <div className="space-y-2" data-project-agent-settings>
        <p className={labelClassName}>{t('What agents may do on their own')}</p>
        <SettingSwitch id="project-agent-workflows" label={t('Agents can start workflows')} checked={value.agentWorkflows} onChange={(agentWorkflows) => set({ agentWorkflows })} />
        <SettingSwitch id="project-agent-split-work" label={t('Agents can split work into parallel worktrees')} checked={value.agentSplitWork} onChange={(agentSplitWork) => set({ agentSplitWork })} />
      </div>
      {isGit && (
        <div className="space-y-2 self-end" data-project-new-threads>
          <SettingSwitch id="project-new-thread-worktrees" label={t('New threads get a worktree of their own')} checked={value.newThreadWorktrees} onChange={(newThreadWorktrees) => set({ newThreadWorktrees })} />
        </div>
      )}
      <ProjectClaudeChromeField value={value.claudeChrome} onChange={(claudeChrome) => set({ claudeChrome })} />
      <div className="space-y-2" data-project-computer-use={value.computerUse}>
        <Label className={labelClassName}>
          <Monitor className="size-3.5" aria-hidden="true" />
          {t('Computer use')}
        </Label>
        <ToggleGroup type="single" size="xs" variant="segmented" value={value.computerUse} aria-label={t('Computer use')}
          onValueChange={(next) => {
            if (next === 'off' || next === 'ask' || next === 'on') set({ computerUse: next })
          }}>
          <ToggleGroupItem value="off">{t('Off')}</ToggleGroupItem>
          <ToggleGroupItem value="ask">{t('Each chat')}</ToggleGroupItem>
          <ToggleGroupItem value="on">{t('Every chat')}</ToggleGroupItem>
        </ToggleGroup>
        {value.computerUse !== 'off' && (
          <SettingSwitch id="project-computer-use-agent-pick" label={t('Agents can pick the window')} checked={value.computerUseAgentPick} onChange={(computerUseAgentPick) => set({ computerUseAgentPick })} />
        )}
      </div>
    </>
  )
}

function SettingSwitch({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <Label htmlFor={id} className="min-w-0 text-sm font-normal">
        {label}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} data-setting={id} />
    </div>
  )
}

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

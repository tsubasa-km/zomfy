import { useId, useRef } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { CODEX_FAST_MODE_OPTION, type ChatAgentOption } from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/i18n/i18n'
import { effortName } from '@/lib/chat-effort-label'

// The composer pickers for an external ACP agent's own session options, laid out as Claude's are
// (NativeChatSessionOptionPicker, NativeChatPermissionModePicker): its mode as a chip, and its
// models with the model's effort pinned under them in the agent-and-model menu.

type Change = (optionId: string, value: string) => void

/** The picked choice's name, as the composer shows an option. */
export function choiceName(option: ChatAgentOption): string {
  const name = option.choices.find((c) => c.value === option.currentValue)?.name ?? option.currentValue
  return option.category === 'thought_level' ? effortName(option.currentValue, name) : name
}

function modelChoiceFilter(value: string, search: string, keywords?: string[]): number {
  const haystack = [value, ...(keywords ?? [])].join(' ').toLowerCase()
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean)
  return terms.every((term) => haystack.includes(term)) ? 1 : 0
}

/** The agent's mode (OpenCode's Build/Plan, an ACP session mode…), where Claude shows permissions. */
export function NativeChatAgentModePicker({ option, onChange }: { option: ChatAgentOption; onChange: Change }) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-native-chat-agent-option={option.id}
              aria-label={`${option.name} ${choiceName(option)}`}
              className="max-w-40 min-w-0 shrink"
            >
              <span className="truncate">{choiceName(option)}</span>
              <ChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {option.name}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" side="top" collisionPadding={8} className="w-72 select-none">
        <DropdownMenuRadioGroup aria-label={option.name} value={option.currentValue}>
          {option.choices.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.value}
              value={choice.value}
              data-agent-choice={choice.value}
              onSelect={() => choice.value !== option.currentValue && onChange(option.id, choice.value)}
            >
              <div className="min-w-0 py-0.5">
                <div>{choice.name}</div>
                {choice.description ? <div className="text-xs font-normal text-muted-foreground">{choice.description}</div> : null}
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A searchable list of the agent's models, with its effort levels, Fast mode (when offered) under it. */
export function NativeChatAgentModelChoices({
  model,
  effort,
  speed,
  onChange,
  onDone
}: {
  model: ChatAgentOption
  effort: ChatAgentOption | null
  /** Codex's Fast-mode option (docs/specs/codex-fast-mode.md); null when the model has no Fast tier. */
  speed: ChatAgentOption | null
  onChange: Change
  /** Closes the menu the list sits in. */
  onDone: () => void
}) {
  const search = useRef<HTMLInputElement>(null)
  const effortLabelId = useId()
  const speedLabelId = useId()
  return (
    <>
      <Command surface="inline" density="menu" label={t('Search models…')} filter={modelChoiceFilter} defaultValue={model.currentValue}>
        <CommandInput ref={search} placeholder={t('Search models…')} />
        <CommandList
          onMouseDown={(event) => {
            event.preventDefault()
            search.current?.focus()
          }}
        >
          <CommandEmpty>{t('No models match your search.')}</CommandEmpty>
          <CommandGroup>
            {model.choices.map((choice) => {
              const selected = choice.value === model.currentValue
              return (
                <CommandItem
                  key={choice.value}
                  value={choice.value}
                  keywords={[choice.name, choice.description ?? '']}
                  selection="palette"
                  aria-current={selected || undefined}
                  data-model={choice.value}
                  onSelect={() => {
                    if (!selected) onChange(model.id, choice.value)
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{choice.name}</div>
                    {choice.description ? (
                      <div className="truncate text-xs font-normal text-muted-foreground">{choice.description}</div>
                    ) : null}
                  </div>
                  <span className="ml-auto flex size-3.5 shrink-0 items-center justify-center">
                    {selected ? <Check className="size-3.5 text-muted-foreground" /> : null}
                  </span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        </CommandList>
      </Command>
      {effort && effort.choices.length > 0 ? (
        <div className="border-t border-border p-1">
          <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-2">
            <span id={effortLabelId} className="text-xs text-muted-foreground">
              {effort.name}
            </span>
            <ToggleGroup
              type="single"
              variant="segmented"
              size="xs"
              spacing={0.5}
              role="radiogroup"
              aria-labelledby={effortLabelId}
              value={effort.currentValue}
              onValueChange={(value) => {
                onDone()
                if (value && value !== effort.currentValue) onChange(effort.id, value)
              }}
              className="-ml-2 flex-wrap"
            >
              {effort.choices.map((choice) => (
                <ToggleGroupItem key={choice.value} value={choice.value} title={choice.description ?? choice.name} data-effort={choice.value}>
                  {effortName(choice.value, choice.name)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      ) : null}
      {speed && speed.choices.length > 0 ? (
        <div className="border-t border-border p-1">
          <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-2">
            <span id={speedLabelId} className="text-xs text-muted-foreground">
              {speed.name}
            </span>
            <ToggleGroup
              type="single"
              variant="segmented"
              size="xs"
              spacing={0.5}
              role="radiogroup"
              aria-labelledby={speedLabelId}
              value={speed.currentValue}
              onValueChange={(value) => {
                // Unlike effort, toggling Fast leaves the menu open to adjust the model too.
                if (value && value !== speed.currentValue) onChange(speed.id, value)
              }}
              className="-ml-2 flex-wrap"
            >
              {speed.choices.map((choice) => (
                <ToggleGroupItem key={choice.value} value={choice.value} title={choice.description ?? choice.name} data-speed={choice.value}>
                  {choice.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
      ) : null}
    </>
  )
}

/** Splits an agent's options into the pickers' slots; anything else gets a mode-style picker of its own. */
export function agentOptionSlots(options: ChatAgentOption[]): {
  mode: ChatAgentOption | null
  model: ChatAgentOption | null
  effort: ChatAgentOption | null
  /** Codex's Fast mode, pinned with model and effort when the model offers it (docs/specs/codex-fast-mode.md). */
  speed: ChatAgentOption | null
  others: ChatAgentOption[]
} {
  const mode = options.find((o) => o.category === 'mode') ?? null
  const model = options.find((o) => o.category === 'model') ?? null
  const effort = model ? (options.find((o) => o.category === 'thought_level') ?? null) : null
  const speed = model ? (options.find((o) => o.category === 'speed' || o.id === CODEX_FAST_MODE_OPTION) ?? null) : null
  const others = options.filter((o) => o !== mode && o !== model && o !== effort && o !== speed && o.choices.length > 0)
  return { mode, model, effort, speed, others }
}

/** The agent pickers' slots with what the trigger names after the model: effort, and Fast while it is on (docs/specs/codex-fast-mode.md). */
export function agentPickerLabels(options: ChatAgentOption[], starting: boolean): { slots: ReturnType<typeof agentOptionSlots>; detail: string | null; fastOn: boolean } {
  const slots = agentOptionSlots(options)
  const fastOn = slots.speed?.currentValue === 'on'
  const detail = slots.model
    ? [slots.effort ? choiceName(slots.effort) : null, fastOn ? t('Fast') : null].filter(Boolean).join(' · ') || null
    : starting ? t('Starting…') : null
  return { slots, detail, fastOn }
}

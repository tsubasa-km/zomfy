// What the open chat runs with, for the chip in its header (docs/specs/mobile/catch-up-2026-12.md,
// change 9; the desktop's docs/specs/composer-effort.md, codex-fast-mode.md, codex-and-acp-parity.md):
// a Claude chat's model and effort from its options and its folder's catalog ("Opus · High", the
// default named as such); a Codex or ACP chat's from the options its agent reports (model, effort,
// Fast). And what the sheet behind the chip offers, permission modes included. No React Native
// imports, so it is tested with bun.

import {
  agentPermissionModes,
  CODEX_FAST_MODE_OPTION,
  PERMISSION_MODE_ORDER,
  permissionModeOfAgent,
  type ChatAgentOption,
  type ChatModel,
  type ChatPermissionMode,
  type SessionInfo
} from '@zomfy/protocol'
import type { Translate } from './i18n'

const EFFORT_NAMES: Record<string, string> = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }

/** A known effort id in the person's language; any other level by the agent's own label. */
export const effortName = (value: string, t: Translate, label = value): string => (EFFORT_NAMES[value] ? t(EFFORT_NAMES[value]) : label)

export const PERMISSION_NAMES: Record<ChatPermissionMode, string> = {
  plan: 'Plan mode',
  default: 'Ask for approval',
  acceptEdits: 'Accept edits',
  auto: 'Auto',
  bypassPermissions: 'Full access'
}

/** A Codex or ACP agent's options sorted by what they are: its mode, model, effort and Fast mode. */
export function agentSlots(options: readonly ChatAgentOption[]): { mode: ChatAgentOption | null; model: ChatAgentOption | null; effort: ChatAgentOption | null; speed: ChatAgentOption | null } {
  const model = options.find((o) => o.category === 'model') ?? null
  return {
    mode: options.find((o) => o.category === 'mode') ?? null,
    model,
    effort: model ? (options.find((o) => o.category === 'thought_level') ?? null) : null,
    speed: model ? (options.find((o) => o.category === 'speed' || o.id === CODEX_FAST_MODE_OPTION) ?? null) : null
  }
}

const choiceName = (option: ChatAgentOption): string => option.choices.find((c) => c.value === option.currentValue)?.name ?? option.currentValue

/** The chip's words: the model, then the effort (the default marked), then Fast while it is on. */
export function chipText(info: Pick<SessionInfo, 'agent' | 'options' | 'agentState' | 'defaultEffort'>, claudeModels: readonly ChatModel[], t: Translate): string {
  if (info.agent !== 'claude') {
    const slots = agentSlots(info.agentState?.options ?? [])
    if (!slots.model) return info.agentState?.phase === 'starting' ? t('Starting…') : t('Default')
    return [
      choiceName(slots.model),
      slots.effort ? effortName(slots.effort.currentValue, t, choiceName(slots.effort)) : null,
      slots.speed?.currentValue === 'on' ? t('Fast') : null
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const model = claudeModels.find((m) => m.value === (info.options.model ?? 'default'))
  // Claude's default entry has a long name ("Default (recommended)"); the chip is short.
  const name = !model || model.value === 'default' ? (info.options.model ?? t('Default')) : model.displayName
  if (info.options.effort) return `${name} · ${effortName(info.options.effort, t)}`
  // The effort the model starts at when none is picked, marked as the default.
  const resolved = info.defaultEffort && info.defaultEffort.model === (info.options.model ?? null) ? info.defaultEffort.effort : null
  if (resolved) return `${name} · ${t('{effort} (default)', { effort: effortName(resolved, t) })}`
  return name
}

/** The order the desktop's picker lists them in: least access to most. */
const LEAST_TO_MOST: readonly ChatPermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions']
const byAccess = (modes: readonly ChatPermissionMode[]): ChatPermissionMode[] => LEAST_TO_MOST.filter((mode) => modes.includes(mode))

/** The permission modes the sheet offers: Claude's (Auto only for a model that supports it), else those the agent can be put in. */
export function permissionModes(info: Pick<SessionInfo, 'agent' | 'options' | 'agentState'>, claudeModels: readonly ChatModel[]): ChatPermissionMode[] {
  if (info.agent !== 'claude') return byAccess(agentPermissionModes(info.agent, info.agentState?.options ?? []))
  const model = claudeModels.find((m) => m.value === (info.options.model ?? 'default'))
  return byAccess(PERMISSION_MODE_ORDER.filter((mode) => mode !== 'auto' || model?.supportsAutoMode === true))
}

/** The mode the chat is in now: Claude's stored one; an agent's as its options stand. */
export function currentPermission(info: Pick<SessionInfo, 'agent' | 'options' | 'agentState'>): ChatPermissionMode | null {
  if (info.agent === 'claude') return info.options.permissionMode
  return permissionModeOfAgent(info.agent, info.agentState?.options ?? [], info.options.permissionMode)
}

/** The first letter of the agent, on its own mark, where the desktop draws the agent's icon. */
export const agentLetter = (label: string): string => label.charAt(0).toUpperCase()

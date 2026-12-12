import { CHAT_AGENT_OPTION_IDS, CODEX_FAST_MODE_OPTION, type ChatAgentOption, type ThreadModelOptions } from '@zomfy/protocol'

export function agentModelOption(options: ChatAgentOption[]): ChatAgentOption | undefined {
  return options.find((option) => option.id === CHAT_AGENT_OPTION_IDS.model || option.category === 'model')
}

export function agentEffortOption(options: ChatAgentOption[]): ChatAgentOption | undefined {
  return options.find((option) => option.category === 'thought_level' || option.id === 'reasoning_effort')
}

/** Codex's Fast-mode option (docs/specs/codex-fast-mode.md): codex-acp's own, or Direct's same-shaped one. */
export function agentFastModeOption(options: ChatAgentOption[]): ChatAgentOption | undefined {
  return options.find((option) => option.category === 'speed' || option.id === CODEX_FAST_MODE_OPTION)
}

export async function applyAgentModelOptions(
  agentName: string,
  choices: () => ChatAgentOption[],
  set: (id: string, value: string) => Promise<void>,
  requested: ThreadModelOptions
): Promise<void> {
  async function apply(find: typeof agentModelOption, value: string | null, field: string) {
    if (value === null) return
    const option = find(choices())
    if (!option?.choices.some((choice) => choice.value === value)) {
      throw new Error(`${agentName} does not offer ${field} "${value}" in this thread.`)
    }
    if (option.currentValue !== value) await set(option.id, value)
    if (find(choices())?.currentValue !== value) {
      throw new Error(`${agentName} did not apply ${field} "${value}".`)
    }
  }
  // Off needs nothing from a model that offers no Fast; On must be refused there.
  async function applyFastMode(value: string | null | undefined) {
    if (value === null || value === undefined) return
    const option = agentFastModeOption(choices())
    if (!option) {
      if (value === 'on') throw new Error(`${agentName} does not offer fast mode in this thread.`)
      return
    }
    if (!option.choices.some((choice) => choice.value === value)) {
      throw new Error(`${agentName} does not offer fast mode "${value}" in this thread.`)
    }
    if (option.currentValue !== value) await set(option.id, value)
    if (agentFastModeOption(choices())?.currentValue !== value) {
      throw new Error(`${agentName} did not apply fast mode "${value}".`)
    }
  }
  await apply(agentModelOption, requested.model, 'model')
  await apply(agentEffortOption, requested.effort, 'effort')
  await applyFastMode(requested.fastMode)
}

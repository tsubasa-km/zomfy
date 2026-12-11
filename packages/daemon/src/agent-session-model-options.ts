import { CHAT_AGENT_OPTION_IDS, type ChatAgentOption, type ThreadModelOptions } from '@zomfy/protocol'

export function agentModelOption(options: ChatAgentOption[]): ChatAgentOption | undefined {
  return options.find((option) => option.id === CHAT_AGENT_OPTION_IDS.model || option.category === 'model')
}

export function agentEffortOption(options: ChatAgentOption[]): ChatAgentOption | undefined {
  return options.find((option) => option.category === 'thought_level' || option.id === 'reasoning_effort')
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
  await apply(agentModelOption, requested.model, 'model')
  await apply(agentEffortOption, requested.effort, 'effort')
}

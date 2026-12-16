import { useEffect, useState } from 'react'
import type { ChatAgentId, ChatPermissionMode, ProjectThreadDefaults, ThreadModelOptions } from '@zomfy/protocol'
import { AGENT_DEFAULTS, unavailableThreadOptions, useProjectThreadCatalog } from '@/features/project-thread-defaults'
import { effortName } from '@/lib/chat-effort-label'
import type { HostAddress } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'

export function useProjectThreadStart(hostId: HostAddress, projectId: string | null, defaults: ProjectThreadDefaults | undefined, agent: ChatAgentId, mode: ChatPermissionMode) {
  const supportedAgent = agent === 'claude' || agent === 'codex' ? agent : null
  const scope = JSON.stringify([hostId, projectId, supportedAgent])
  const [pick, setPick] = useState<{ scope: string; options: ThreadModelOptions } | null>(null)
  useEffect(() => {
    setPick((current) => current?.scope === scope ? current : null)
  }, [scope])
  const own = pick?.scope === scope ? pick.options : undefined
  const options = supportedAgent ? own ?? defaults?.[supportedAgent] : undefined
  const catalog = useProjectThreadCatalog(hostId, projectId, options ? supportedAgent : null, options?.model ?? null)
  const current = catalog.status === 'ready' ? catalog.value : null
  const invalid = options && current ? unavailableThreadOptions(options, current) : null
  const needsCatalog = Boolean(options?.model || options?.effort || options?.fastMode)
  const autoUnavailable = agent === 'claude' && current?.supportsAutoMode === false
  let issue: string | null = null
  if (invalid?.model || invalid?.effort || invalid?.fastMode) issue = t('The starting model, effort or Fast mode is unavailable. Pick another or use the agent default.')
  else if (autoUnavailable && mode === 'auto') issue = t('This model does not support Auto permissions. Choose a different model or permission mode.')
  else if (needsCatalog && catalog.status === 'error') issue = t('Could not check the starting model, effort or Fast mode. Try again or use the agent default.')
  const effort = options?.effort ?? current?.defaultEffort

  return {
    options,
    own: own !== undefined,
    catalog,
    autoUnavailable,
    issue,
    checking: needsCatalog && catalog.status === 'loading',
    modelLabel: current?.model?.name ?? options?.model ?? t('Agent default'),
    effortLabel: effort ? effortName(effort, current?.efforts.find((entry) => entry.value === effort)?.name) : t('Default'),
    fastOn: options?.fastMode === 'on',
    set: (value: ThreadModelOptions) => setPick({ scope, options: value }),
    useAgentDefaults: () => setPick({ scope, options: AGENT_DEFAULTS }),
    reset: () => setPick((current) => current === pick ? null : current)
  }
}

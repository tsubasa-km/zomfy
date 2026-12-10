import { ChatAgentLaunchSettings } from './ChatAgentLaunchSettings'
import { HostAgentPicker, useHostAgentPick } from './HostAgentPicker'
import { useSettingsSearchQuery } from './SettingsSection'
import { searchedAgent } from './settings-navigation'

/**
 * Each agent's own settings on each host (docs/specs/per-agent-settings.md): the host and agent are
 * picked at the top, and the picked agent's section follows in the layout every agent shares. The
 * settings for every agent are on Agent defaults.
 */
export function AgentsPane() {
  const pick = useHostAgentPick(searchedAgent(useSettingsSearchQuery()))
  return (
    <div className="space-y-5">
      <HostAgentPicker pick={pick} />
      {pick.host && pick.agent ? <ChatAgentLaunchSettings key={`${pick.host.id}:${pick.agent.id}`} host={pick.host} agent={pick.agent} /> : null}
    </div>
  )
}

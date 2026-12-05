import { allWorkspaces, useStore } from '@/session-store'
import { LOCAL_HOST, type HostId } from '@/daemon/hosts'
import { placeForNewOf } from '@/lib/front-tab-of'

// The host whose skills the Skills page shows first (SkillsPage.tsx): the one of the place for something
// new while it is connected, else this computer.

export function useDefaultSkillsHost(): HostId {
  return useStore((s) => {
    const active = allWorkspaces(s).find((w) => w.id === placeForNewOf(s))?.hostId
    return active && s.hosts[active]?.connection.kind === 'connected' ? active : LOCAL_HOST
  })
}

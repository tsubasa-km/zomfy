import { allFolders, useStore } from '@/session-store'
import { LOCAL_HOST, type HostAddress } from '@/daemon/hosts'
import { usePlaceForNew } from '@/lib/front-tab'

// The host whose skills the Skills page shows first (SkillsPage.tsx): the one of the place for something
// new while it is connected, else this computer.

export function useDefaultSkillsHost(): HostAddress {
  const place = usePlaceForNew()
  return useStore((s) => {
    const active = allFolders(s).find((w) => w.id === place)?.hostId
    return active && s.hosts[active]?.connection.kind === 'connected' ? active : LOCAL_HOST
  })
}

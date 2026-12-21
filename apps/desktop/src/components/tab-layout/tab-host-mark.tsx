import { useMemo } from 'react'
import { allFolders, useStore } from '@/session-store'
import { FLOATING_TABS } from '@/lib/window-role'
import { LOCAL_HOST } from '@/daemon/hosts'
import { HostIcon } from '@/components/terminal/ShellIcon'
import { tabFolderId, type Tab } from './tab-model'

// In the floating panel, a tab shows a small mark of its host before its own icon while the panel holds tabs
// of more than one host (docs/specs/floating-panel-without-project.md, "Tabs of other hosts"): the machine
// icon the sidebar's rows use. Tabs of this computer show none.

/** The host a tab's mark shows. */
export interface TabHost {
  id: string
  label: string
  platform?: string
}

/**
 * Each tab's host to mark, by tab id: only in the floating panel, only while its tabs are of more than one
 * host, and only for tabs of another host than this computer.
 */
export function useTabHosts(layoutKey: string, tabs: readonly Tab[]): ReadonlyMap<string, TabHost> {
  // A string, so the strip redraws only when a tab's host changes.
  const key = useStore((s) => {
    if (layoutKey !== FLOATING_TABS) return ''
    const folders = allFolders(s)
    return tabs
      .map((tab) => {
        const hostId = folders.find((w) => w.id === tabFolderId(tab))?.hostId
        const host = hostId ? s.hosts[hostId] : undefined
        return host ? [tab.id, host.id, host.label, host.harness?.host.platform ?? ''].join('\t') : ''
      })
      .filter(Boolean)
      .join('\n')
  })
  return useMemo(() => {
    const rows = key.split('\n').filter(Boolean).map((line) => line.split('\t') as [string, string, string, string])
    if (new Set(rows.map(([, hostId]) => hostId)).size < 2) return new Map()
    return new Map(
      rows.filter(([, hostId]) => hostId !== LOCAL_HOST).map(([tabId, id, label, platform]) => [tabId, { id, label, ...(platform ? { platform } : {}) }] as const)
    )
  }, [key])
}

export function TabHostMark({ host }: { host: TabHost }) {
  return (
    <span data-tab-host-mark={host.id} className="flex shrink-0 text-muted-foreground">
      <HostIcon hostId={host.id} platform={host.platform} className="size-3.5" />
    </span>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Globe, Search } from 'lucide-react'
import { openEditorTab } from '@/session-store'
import { layoutKeyOf } from '@/lib/layout-key'
import { looksLikeSearchQuery, normalizeAddress } from '@/stores/browser-tab-store'
import { groupOfTab, layoutFor, useTabLayout } from '@/stores/tab-layout-store'
import { FileIcon } from '@/components/FileIcon'
import { TabKindIcon } from './TabKindIcon'
import { matchFiles, workspaceFiles } from './workspace-file-index'
import { activateTab, openBrowserTab, tabTitle, useWorkspaceTabs } from './workspace-tab-model'
import type { NewTabItem } from './new-tab-items'
import { t } from '@/i18n/i18n'

// The "+" quick pick's rows for what its field's text can open (NewTabMenu.tsx): matching open tabs,
// files of the pane's workspace, and the text as an address or a search.

/** What the field's text itself can open (an open tab, a file, an address), as rows of their own. */
export interface Row {
  item: NewTabItem
  /** Matched characters of the label, drawn in full contrast. */
  marks?: number[]
  /** Remembered among the recent ones when run. */
  remembered: boolean
}

/** With a query: matching open tabs (all only), files and the text as an address (Panel and all). */
export function useQueryRows(layoutKey: string, workspaceId: string | null, query: string): { before: Row[]; after: Row[] } {
  const tabs = useWorkspaceTabs(layoutKey)
  const meta = useTabLayout((s) => s.meta)
  const [files, setFiles] = useState<string[]>([])
  useEffect(() => {
    if (!workspaceId) return setFiles([])
    let live = true
    void workspaceFiles(workspaceId).then((list) => live && setFiles(list))
    return () => {
      live = false
    }
  }, [workspaceId])
  return useMemo(() => {
    const q = query.trim()
    if (!q) return { before: [], after: [] }
    const lower = q.toLowerCase()
    const before: Row[] = []
    {
      for (const tab of tabs) {
        const title = tabTitle(tab, meta[tab.id])
        if (!title.toLowerCase().includes(lower) || before.length >= 3) continue
        before.push({
          remembered: false,
          item: {
            pin: null,
            id: `tab:${tab.id}`,
            scope: 'panel',
            icon: <TabKindIcon tab={tab} className="shrink-0" />,
            label: title,
            detail: t('Switch to tab'),
            run: () => {
              const group = groupOfTab(layoutFor(layoutKeyOf(layoutKey)), tab.id)
              if (group) activateTab(layoutKey, group.id, tab.id)
            }
          }
        })
      }
    }
    const after: Row[] = []
    if (workspaceId) {
      for (const path of matchFiles(files, q, 5)) {
        after.push({
          remembered: false,
          item: {
            pin: null,
            id: `file:${path}`,
            scope: 'panel',
            icon: <FileIcon name={path} className="size-3.5" />,
            label: path,
            detail: t('Open file'),
            run: () => openEditorTab({ workspaceId, kind: 'file', path, staged: false })
          }
        })
      }
      const search = looksLikeSearchQuery(q)
      const url = normalizeAddress(q)
      after.push({
        remembered: false,
        item: {
          pin: null,
          id: `url:${url}`,
          scope: 'panel',
          icon: search ? <Search className="size-3.5 shrink-0" /> : <Globe className="size-3.5 shrink-0" />,
          label: search ? q : url,
          detail: search ? t('Search Google') : t('Open URL'),
          run: () => openBrowserTab(workspaceId, url)
        }
      })
    }
    return { before, after }
  }, [query, tabs, meta, files, workspaceId, layoutKey])
}

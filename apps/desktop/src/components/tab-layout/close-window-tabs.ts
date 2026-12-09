import { getState } from '@/session-store'
import { getThreads } from '@/features/threads'
import { forgetLayout, tabsOfLayout } from '@/features/layout'
import { getStartTabs, isStartTab } from '@/stores/start-tab-store'
import { getBrowserTabs } from '@/stores/browser-tab-store'
import { getPanelTabs } from '@/stores/panel-tab-store'
import { closeTabs, type Tab } from './tab-model'

/** The tab `id` stands for, from the stores (outside React); null when nothing holds it any more. */
function tabOfId(id: string): Tab | null {
  if (isStartTab(id)) {
    const start = getStartTabs()[id]
    return start ? { kind: 'start', id, createdAt: 0, start } : null
  }
  const s = getState()
  const session = getThreads().find((x) => x.id === id)
  if (session) return { kind: 'chat', id, createdAt: session.createdAt, session }
  const terminal = s.terminals.find((x) => x.id === id)
  if (terminal) return { kind: 'terminal', id, createdAt: terminal.createdAt, terminal }
  const editor = s.editorTabs.find((x) => x.id === id)
  if (editor) return { kind: 'editor', id, createdAt: editor.createdAt, editor }
  const browser = getBrowserTabs().find((x) => x.id === id)
  if (browser) return { kind: 'browser', id, createdAt: browser.createdAt, browser }
  const panel = getPanelTabs().find((x) => x.id === id)
  return panel ? { kind: 'panel', id, createdAt: panel.createdAt, panel } : null
}

/**
 * A pane window closing closes its tabs, pinned ones too, each as if the person closed it in its pane
 * (docs/specs/open-in-new-window.md, "Moving between windows"); nothing moves to another window and threads stay
 * in the sidebar. True when the window may close now, its layout gone; false when a tab stays: an unsaved file
 * the person kept, or an untitled one asking first (once settled, its tabs close and the empty window with them).
 */
export function closeWindowTabs(layoutKey: string): boolean {
  const tabs = tabsOfLayout(layoutKey).flatMap((id) => tabOfId(id) ?? [])
  if (tabs.length > 0 && !closeTabs(layoutKey, tabs)) return false
  forgetLayout(layoutKey)
  return true
}

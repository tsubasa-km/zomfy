import type { ChatPermissionMode } from '@zomfy/protocol'
import { createExternalStore } from './external-store'
import { dropTerminalAgentPins, migratePins } from '../lib/new-tab-pins'

// UI preferences for this window, persisted in localStorage. Defaults follow Orca's
// (shared/default-global-settings.ts). Settings a daemon acts on live in host-settings-store.

export type ThemePreference = 'system' | 'dark' | 'light'
/** Orca's terminal shortcut policy: app shortcuts win inside terminals, or the terminal does. */
export type TerminalShortcutPolicy = 'orca-first' | 'terminal-first'
export type TerminalCursorStyle = 'block' | 'bar' | 'underline'
/** What a right-click in a terminal does: open its menu, or copy the selection / paste as Windows Terminal does. */
export type TerminalRightClick = 'menu' | 'copy-paste'
/** Which Enter sends a chat message; the other one inserts a newline. */
export type ChatSendKey = 'mod-enter' | 'enter'
/** Where the main view goes once a chat message is sent: it stays on the chat, or goes back to New Chat. */
/** How an agent's thinking rows start: closed, open when the reply after them is short, or open. */
export type ChatThinkingDisplay = 'collapsed' | 'short-reply' | 'expanded'
/** How the composer's border shows that the chat waits for the person (docs/specs/composer-waiting-glow.md). */
export type ChatWaitingGlow = 'rainbow' | 'pulse' | 'outline' | 'off'

/** Orca's floatingTerminalTriggerLocation: where the floating workspace toggle lives. */
export type FloatingPaneTriggerLocation = 'floating-button' | 'status-bar'
export type DrawerOpenAction = 'hover' | 'click'

export interface AppSettings {
  theme: ThemePreference
  /** Chromium-style zoom level: each step of 1 scales by 1.2. */
  uiZoomLevel: number
  /** Empty keeps the bundled Geist. */
  appFontFamily: string
  terminalFontFamily: string
  terminalFontSize: number
  terminalLineHeight: number
  terminalCursorStyle: TerminalCursorStyle
  terminalCursorBlink: boolean
  /** Terminal color themes by name (lib/terminal-themes), one for each app mode. */
  terminalThemeDark: string
  terminalThemeLight: string
  terminalScrollbackRows: number
  terminalShortcutPolicy: TerminalShortcutPolicy
  terminalRightClick: TerminalRightClick
  /** Empty follows the terminal font, as in Orca. */
  editorFontFamily: string
  editorFontSize: number
  editorWordWrap: boolean
  editorMinimap: boolean
  notificationsEnabled: boolean
  notifyAgentFinished: boolean
  notifyAgentNeedsYou: boolean
  notifySuppressWhenFocused: boolean
  /** Threads another thread started notify and get unread marks of their own; off, only their asks reach the person. */
  notifyHelperThreads: boolean
  statusBarVisible: boolean
  /** The project sidebar on the left; the title bar's toggle hides it. */
  sidebarVisible: boolean
  /** Status bar item ids the user hid from its context menu. */
  statusBarHiddenItems: string[]
  /** Keybinding overrides by command id; an empty list disables the command's shortcut. */
  keybindings: Record<string, string[]>
  /** Orca's opt-in Skills button in the sidebar. */
  showSkillsButton: boolean
  /** Sidebar nav rows, each hideable from its context menu (Orca's show*Button settings). */
  showTasksButton: boolean
  showProjectsButton: boolean
  showNewChatButton: boolean
  showAutomationsButton: boolean
  showMasterButton: boolean
  showAgentDashboardButton: boolean
  showWorkflowsButton: boolean
  /** The onboarding checklist row was hidden from the sidebar. */
  setupGuideSidebarDismissed: boolean
  /** Orca's floatingTerminalEnabled. */
  floatingPaneEnabled: boolean
  floatingPaneTriggerLocation: FloatingPaneTriggerLocation
  drawerOpenAction: DrawerOpenAction
  /** Agent new chats start with (Orca's defaultTuiAgent); 'claude' unless onboarding or settings pick another. */
  defaultChatAgent: string
  /** The permission mode new Claude chats start in. */
  defaultPermissionMode: ChatPermissionMode
  /** Host new chats and projects start on: 'auto' (where most projects are) or a host id. */
  defaultHost: string
  /** First-run flow finished or skipped; settings can reopen it. */
  onboardingDone: boolean
  /** The guided tour was finished or ended; the command palette and settings start it again. */
  tourDone: boolean
  /** UI language: 'system' follows the OS. Read once per window load (i18n.ts). */
  language: 'system' | 'en' | 'ja'
  /** Windows: closing the window hides it to the tray instead of quitting (Orca's minimizeToTrayOnClose). */
  minimizeToTrayOnClose: boolean
  /** Composer dictation, sent only to the transcription endpoint configured below. */
  voiceDictationEnabled: boolean
  /** OpenAI-compatible `/audio/transcriptions` base URL, e.g. https://api.openai.com/v1 or a local server. */
  dictationEndpoint: string
  dictationModel: string
  dictationApiKey: string
  /** Empty lets the service detect the language. */
  dictationLanguage: string
  /** Cmd/Ctrl+Enter by default, so Enter and Shift+Enter both write newlines in the markdown composer. */
  chatSendKey: ChatSendKey
  /** Experimental: a markdown memo per chat, kept by the session's host. */
  chatMemosEnabled: boolean
  /** docs/specs/visible-thinking.md */
  chatThinkingDisplay: ChatThinkingDisplay
  /** Which one-time moves of saved values (SETTINGS_REVISION) these settings have had. */
  settingsRevision: number
  /** The Zomfy Relay features the person wants (docs/specs/relay-settings.md): `phone`, `discord`, … */
  relayFeatures: string[]
  /** docs/specs/composer-waiting-glow.md */
  chatWaitingGlow: ChatWaitingGlow
  /** "+" menu items pinned as tab-strip buttons, in pin order (docs/specs/new-tab-menu-and-pins.md). */
  newTabPins: string[]
  /** Hours a seen thread stays Your turn after its last activity before it goes Quiet; 0 never (docs/specs/turn-taking-states.md). */
  chatQuietAfterHours: number
  /** The GitHub login the issue composer last created issues as; empty: gh's active one (docs/specs/feedback-to-issues.md). */
  issueAccount: string
  /** The host and agent the host × agent settings pages show; empty falls back (docs/specs/settings-host-agent-scope.md). */
  settingsHost: string
  settingsAgent: string
  /** The feedback tool in the installed app (docs/specs/feedback-to-issues.md); the dev server always has it. */
  developerTools: boolean
}

/** Bumped with each move of a saved default; a window saved before it gets the move once. */
export const SETTINGS_REVISION = 6

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  uiZoomLevel: 0,
  appFontFamily: '',
  terminalFontFamily: '',
  terminalFontSize: 14,
  terminalLineHeight: 1,
  terminalCursorStyle: 'block',
  terminalCursorBlink: true,
  terminalThemeDark: 'Default Dark',
  terminalThemeLight: 'Default Light',
  terminalScrollbackRows: 5_000,
  // The terminal keeps its own keys, and right-click copies or pastes as in Windows Terminal
  // (Shift+right-click opens the menu). Revision 6 moves the old defaults to these.
  terminalShortcutPolicy: 'terminal-first',
  terminalRightClick: 'copy-paste',
  editorFontFamily: '',
  editorFontSize: 13,
  editorWordWrap: true,
  editorMinimap: false,
  notificationsEnabled: true,
  notifyAgentFinished: true,
  notifyAgentNeedsYou: true,
  notifySuppressWhenFocused: true,
  notifyHelperThreads: false,
  statusBarVisible: true,
  sidebarVisible: true,
  statusBarHiddenItems: [],
  keybindings: {},
  showSkillsButton: false,
  showTasksButton: true,
  showProjectsButton: true,
  showNewChatButton: true,
  showAutomationsButton: true,
  showMasterButton: true,
  showAgentDashboardButton: true,
  showWorkflowsButton: true,
  setupGuideSidebarDismissed: false,
  floatingPaneEnabled: true,
  // In the status bar, at the window's edge: a button floating over the page covered composers'
  // send buttons and panel rows wherever it was left.
  floatingPaneTriggerLocation: 'status-bar',
  drawerOpenAction: 'hover',
  defaultChatAgent: 'claude',
  defaultPermissionMode: 'auto',
  defaultHost: 'auto',
  onboardingDone: false,
  tourDone: false,
  language: 'system',
  minimizeToTrayOnClose: false,
  voiceDictationEnabled: false,
  dictationEndpoint: '',
  dictationModel: 'whisper-1',
  dictationApiKey: '',
  dictationLanguage: '',
  chatSendKey: 'mod-enter',
  chatMemosEnabled: true,
  chatThinkingDisplay: 'expanded',
  settingsRevision: SETTINGS_REVISION,
  relayFeatures: ['phone'],
  chatWaitingGlow: 'rainbow',
  newTabPins: ['shell:default'],
  chatQuietAfterHours: 24,
  issueAccount: '',
  settingsHost: '',
  settingsAgent: '',
  developerTools: false
}

export type SettingKey = keyof AppSettings

export const STORAGE_KEY = 'zomfy.settings.v1'

/**
 * Settings that hold one of a fixed set of strings, with the values allowed for each. A saved value
 * outside its set falls back to the default; a string-union setting opts in by listing its values here.
 */
const SETTING_CHOICES: ReadonlyMap<string, readonly unknown[]> = new Map<SettingKey, readonly unknown[]>([
  ['drawerOpenAction', ['hover', 'click'] satisfies DrawerOpenAction[]]
])

/** Whether `value` may be kept for `key`: always, unless the key lists its allowed values. */
export function isAllowedSettingValue(key: string, value: unknown): boolean {
  const choices = SETTING_CHOICES.get(key)
  return !choices || choices.includes(value)
}

/**
 * Every key is saved, so a new default reaches a saved window only through a move here. Revision 1:
 * thinking starts expanded, where "expand when the reply is short" was the default before. Revision 2:
 * the Terminal pin became the default terminal. Revision 3: the "After sending" choice left for Shift
 * on the send button (docs/specs/send-and-new-thread.md). Revision 4: the floating panel's two settings
 * renamed for the pane it is. Revision 5: the pins of the removed terminal agent leaves dropped
 * (docs/specs/agents-only-as-chats.md). Revision 6: the terminal's old
 * right-click and shortcut defaults move to the new ones.
 */
export function migrateSettings(saved: Record<string, unknown>): Record<string, unknown> {
  const revision = typeof saved.settingsRevision === 'number' ? saved.settingsRevision : 0
  if (revision >= SETTINGS_REVISION) return saved
  const moved: Record<string, unknown> = { ...saved, settingsRevision: SETTINGS_REVISION }
  if (revision < 1 && moved.chatThinkingDisplay === 'short-reply') moved.chatThinkingDisplay = 'expanded'
  // Revision 2: the generic Terminal pin became the default terminal (docs/specs/panes-as-workspaces.md).
  if (revision < 2 && Array.isArray(moved.newTabPins)) {
    moved.newTabPins = migratePins(moved.newTabPins.filter((p): p is string => typeof p === 'string'))
  }
  // Revision 3: sending with Shift opens New thread; there is no standing choice to keep.
  if (revision < 3) delete moved.chatAfterSend
  // Revision 4: the floating panel's settings are named for the pane it is (plan leaf V1).
  if (revision < 4) {
    for (const [from, to] of [['floatingWorkspaceEnabled', 'floatingPaneEnabled'], ['floatingWorkspaceTriggerLocation', 'floatingPaneTriggerLocation']] as const) {
      if (from in moved) moved[to] ??= moved[from]
      delete moved[from]
    }
  }
  // Revision 5: no agent starts in a terminal any more; its leaves' pins point at nothing.
  if (revision < 5 && Array.isArray(moved.newTabPins)) {
    moved.newTabPins = dropTerminalAgentPins(moved.newTabPins.filter((p): p is string => typeof p === 'string'))
  }
  // Revision 6: new terminal defaults (decided by the person 2026-12-21). Every key is saved, so the
  // old default cannot be told from a pick of it; the person asked for these on, so it moves.
  if (revision < 6) {
    if (moved.terminalRightClick === 'menu') moved.terminalRightClick = 'copy-paste'
    if (moved.terminalShortcutPolicy === 'orca-first') moved.terminalShortcutPolicy = 'terminal-first'
  }
  return moved
}

function readSaved(): AppSettings {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a JSON object; each value is checked against DEFAULT_SETTINGS below.
    const saved = migrateSettings(raw as Record<string, unknown>)
    // Drop keys whose type no longer matches, so a stale value cannot break a reader.
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const [key, value] of Object.entries(saved)) {
      if (!isAllowedSettingValue(key, value)) continue
      const fallback = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key]
      if (fallback !== undefined && typeof value === typeof fallback && Array.isArray(value) === Array.isArray(fallback)) {
        merged[key] = value
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every key comes from DEFAULT_SETTINGS with a value of the same runtime type.
    return merged as unknown as AppSettings
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

const store = createExternalStore<AppSettings>(readSaved(), (state) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage can be unavailable; settings then last for this window only.
  }
})

export function getSettings(): AppSettings {
  return store.get()
}

export function getSetting<K extends SettingKey>(key: K): AppSettings[K] {
  return store.get()[key]
}

export function setSetting<K extends SettingKey>(key: K, value: AppSettings[K]): void {
  if (Object.is(store.get()[key], value)) return
  store.update((s) => ({ ...s, [key]: value }))
}

export function setSettings(patch: Partial<AppSettings>): void {
  store.update((s) => ({ ...s, ...patch }))
}

export function resetSetting(key: SettingKey): void {
  setSetting(key, DEFAULT_SETTINGS[key])
}

export function resetAllSettings(): void {
  store.set({ ...DEFAULT_SETTINGS })
}

/** One setting as React state; the component re-renders only when that value changes. */
export function useSetting<K extends SettingKey>(key: K): AppSettings[K] {
  return store.use((s) => s[key])
}

/** Selector form, for derived values; return a stable value (primitive or stored object). */
export function useSettings<T>(select: (s: AppSettings) => T): T {
  return store.use(select)
}

/** Fires after any change, with the new and previous settings; returns an unsubscribe. */
export function onSettingsChange(listener: (next: AppSettings, previous: AppSettings) => void): () => void {
  let previous = store.get()
  return store.subscribe(() => {
    const next = store.get()
    const before = previous
    previous = next
    listener(next, before)
  })
}

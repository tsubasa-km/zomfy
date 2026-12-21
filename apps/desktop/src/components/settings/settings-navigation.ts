import { Bell, BookOpen, Bot, Blocks, Cloud, Crown, Keyboard, KeyRound, Mic, Monitor, Palette, Server, Settings2, SlidersHorizontal, Smartphone, SquareTerminal, TextCursorInput, type LucideIcon } from 'lucide-react'
import { CHAT_AGENT_IDS, chatAgentLabel, type ChatAgentId } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'

// Orca's settings sidebar groups and sections (hooks/settings-navigation-*-sections.ts), trimmed
// to what the harness has. Search entries mirror each pane's rows so search finds a setting.

export interface SettingsSearchEntry {
  title: string
  description?: string
  keywords?: readonly string[]
  /** One agent's own setting: a search that finds it shows that agent's section. */
  agent?: ChatAgentId
}

export interface SettingsNavSection {
  id: string
  title: string
  description: string
  icon: LucideIcon
  group: string
  entries: readonly SettingsSearchEntry[]
}

export const SETTINGS_NAV_GROUPS = [
  { id: 'capabilities', title: t('AI Capabilities') },
  { id: 'setup', title: t('Set Up') },
  { id: 'workflows', title: t('Terminal') },
  { id: 'interface', title: t('Interface') },
  { id: 'remote', title: t('Remote Hosts') }
] as const

export const SETTINGS_SECTIONS: readonly SettingsNavSection[] = [
  {
    id: 'agent-defaults',
    title: t('Agent defaults'),
    description: t('Settings for every agent: the default agent, default permissions and thread titles.'),
    icon: Settings2,
    group: 'capabilities',
    entries: [
      { title: t('Default agent'), keywords: ['agent', 'new thread', 'worktree'] },
      { title: t('Default permissions'), keywords: ['permission', 'auto', 'approval', 'mode'] },
      { title: t('Summarize thread titles'), keywords: ['title', 'summary', 'thread', 'haiku', 'codex', 'claude'] }
    ]
  },
  {
    id: 'agents',
    title: t('Agents'),
    description: t('Each agent on each host: its version, command, environment and own settings.'),
    icon: Bot,
    group: 'capabilities',
    entries: [
      { title: t('Command'), keywords: ['path', 'executable', 'cli', 'acp', 'claude', 'codex'] },
      { title: t('Environment'), keywords: ['environment', 'variable', 'account', 'profile', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR'] },
      { title: t('Claude in Chrome'), keywords: ['Chrome', 'browser', 'extension', '--chrome'], agent: 'claude' },
      { title: t('Codex connection'), keywords: ['Codex', 'ACP', 'App Server', 'Direct', 'connection'], agent: 'codex' },
      ...CHAT_AGENT_IDS.map((id) => ({ title: chatAgentLabel(id), keywords: [id, 'version', 'update', 'install'], agent: id }))
    ]
  },
  {
    id: 'computer-use',
    title: t('Computer use'),
    description: t('Agents act in a desktop window through Cua Driver, on hosts that allow it.'),
    icon: Monitor,
    group: 'capabilities',
    entries: [{ title: t('Computer use'), keywords: ['computer use', 'Cua Driver', 'window', 'desktop', 'mouse', 'keyboard', 'install'] }]
  },
  {
    id: 'secrets',
    title: t('Secrets & environment'),
    description: t('API keys agents get as environment variables, and the environment new processes start with.'),
    icon: KeyRound,
    group: 'capabilities',
    entries: [
      { title: t('Secrets'), keywords: ['secret', 'api key', 'token', 'credential', 'XAI_API_KEY', 'OPENAI_API_KEY'] },
      { title: t('Reload environment'), keywords: ['environment', 'reload', 'PATH', 'setx', 'variable', 'profile'] }
    ]
  },
  {
    id: 'skills',
    title: t('Skills'),
    description: t('Browse the agent skills on each host.'),
    icon: BookOpen,
    group: 'capabilities',
    entries: [
      { title: t('Open Skills'), keywords: ['skills', 'SKILL.md', 'browse'] },
      { title: t('Show Skills in sidebar'), keywords: ['skills', 'sidebar', 'button'] }
    ]
  },
  {
    id: 'plugins',
    title: t('Plugins'),
    description: t('Panels and commands from plugin folders on this computer.'),
    icon: Blocks,
    group: 'capabilities',
    entries: [
      { title: t('Plugins folder'), keywords: ['plugin', 'install', 'folder', 'orca-plugin.json'] },
      { title: t('Installed plugins'), keywords: ['plugin', 'enable', 'disable', 'panel', 'command'] }
    ]
  },
  {
    id: 'general',
    title: t('General'),
    description: t('Folder defaults, app setup, and maintenance.'),
    icon: SlidersHorizontal,
    group: 'setup',
    entries: [
      { title: t('Status bar'), keywords: ['footer', 'status bar'] },
      { title: t('Minimize to Tray on Close'), keywords: ['tray', 'minimize', 'close', 'background'] },
      { title: t('Language'), keywords: ['language', 'japanese', 'english', 'locale', '言語', '日本語'] },
      { title: t('Developer tools'), keywords: ['developer', 'feedback', 'issue', 'bug', 'report', 'github', '開発者', 'フィードバック'] },
      { title: t('Run setup again'), keywords: ['onboarding', 'welcome', 'first run', 'setup'] },
      { title: t('Take the tour'), keywords: ['tour', 'tutorial', 'guide', 'help', 'walkthrough'] },
      { title: t('Reset all settings'), keywords: ['defaults', 'restore'] }
    ]
  },
  {
    id: 'terminal',
    title: t('Terminal'),
    description: t('Shells, renderer, sessions, and terminal behavior.'),
    icon: SquareTerminal,
    group: 'workflows',
    entries: [
      { title: t('Scrollback'), keywords: ['history', 'lines', 'buffer'] },
      { title: t('Right-click'), keywords: ['right click', 'context menu', 'copy', 'paste', 'mouse', 'windows terminal'] },
      { title: t('Shortcuts in Terminal'), keywords: ['shortcut', 'priority', 'policy', 'keybindings'] },
      { title: t('Default shell'), keywords: ['shell', 'powershell', 'bash', 'zsh', 'cmd'] }
    ]
  },
  {
    id: 'appearance',
    title: t('Appearance'),
    description: t('Theme, zoom, sidebar rows, floating panel, and terminal appearance.'),
    icon: Palette,
    group: 'interface',
    entries: [
      { title: t('Theme'), keywords: ['dark', 'light', 'system', 'color'] },
      { title: t('UI Zoom'), keywords: ['zoom', 'scale', 'size'] },
      { title: t('Tool drawer'), keywords: ['drawer', 'hover', 'click'] },
      { title: t('IDE Font'), keywords: ['font', 'typeface', 'typography'] },
      { title: t('Show Tasks Button'), keywords: ['tasks', 'sidebar', 'button', 'issues'] },
      { title: t('Show Automations Button'), keywords: ['automations', 'automation', 'schedule', 'sidebar'] },
      { title: t('Show Skills Button'), keywords: ['skills', 'sidebar', 'button'] },
      { title: t('Show Agent Dashboard Button'), keywords: ['dashboard', 'agents', 'sidebar'] },
      { title: t('Show Onboarding Checklist'), keywords: ['onboarding', 'setup', 'checklist', 'sidebar'] },
      { title: t('Enable Floating Panel'), keywords: ['floating', 'workspace', 'terminal', 'quick panel'] },
      { title: t('Toggle Button Location'), keywords: ['floating', 'status bar', 'button'] },
      { title: t('Colors in Dark Mode'), keywords: ['terminal', 'theme', 'color', 'colour', 'palette', 'dark', 'scheme'] },
      { title: t('Colors in Light Mode'), keywords: ['terminal', 'theme', 'color', 'colour', 'palette', 'light', 'scheme'] },
      { title: t('Terminal Font'), keywords: ['font', 'terminal', 'monospace'] },
      { title: t('Terminal Font Size'), keywords: ['font size', 'terminal'] },
      { title: t('Line Height'), keywords: ['terminal', 'spacing'] },
      { title: t('Cursor Style'), keywords: ['cursor', 'block', 'bar', 'underline'] },
      { title: t('Blinking Cursor'), keywords: ['cursor', 'blink'] }
    ]
  },
  {
    id: 'input',
    title: t('Input & Editing'),
    description: t('Selection and editing behavior.'),
    icon: TextCursorInput,
    group: 'interface',
    entries: [
      { title: t('Editor Font'), keywords: ['editor', 'font', 'monaco'] },
      { title: t('Editor Font Size'), keywords: ['editor', 'font size'] },
      { title: t('Word Wrap'), keywords: ['editor', 'wrap'] },
      { title: t('Minimap'), keywords: ['editor', 'minimap', 'overview'] },
      {
        title: t('Language servers'),
        keywords: ['lsp', 'language server', 'completion', 'diagnostics', 'linter', 'typescript', 'python', 'pyright', 'ruff', 'rust-analyzer', 'gopls', 'clangd', 'eslint']
      },
      { title: t('Send message with'), keywords: ['chat', 'composer', 'enter', 'ctrl', 'cmd', 'send', 'newline'] },
      { title: t('Experimental: thread memos'), keywords: ['chat', 'memo', 'notes', 'markdown', 'experimental'] }
    ]
  },
  {
    id: 'notifications',
    title: t('Notifications'),
    description: t('Native desktop notifications for agent and terminal events.'),
    icon: Bell,
    group: 'interface',
    entries: [
      { title: t('Enable notifications'), keywords: ['notify', 'desktop', 'alert'] },
      { title: t('Agent finished'), keywords: ['done', 'complete', 'turn'] },
      { title: t('Agent needs you'), keywords: ['permission', 'approval', 'attention'] },
      { title: t('Suppress while focused'), keywords: ['focus', 'quiet'] }
    ]
  },
  {
    id: 'voice',
    title: t('Voice'),
    description: t('Dictation in the thread composer.'),
    icon: Mic,
    group: 'interface',
    entries: [
      { title: t('Dictation'), keywords: ['voice', 'speech', 'microphone', 'dictate', 'whisper'] },
      { title: t('Transcription endpoint'), keywords: ['voice', 'whisper', 'url', 'openai', 'endpoint'] },
      { title: t('Model'), keywords: ['voice', 'whisper', 'model'] },
      { title: t('API key'), keywords: ['voice', 'key', 'token', 'openai'] },
      { title: t('Language'), keywords: ['voice', 'language', 'locale'] }
    ]
  },
  {
    id: 'shortcuts',
    title: t('Shortcuts'),
    description: t('Keyboard shortcuts for common actions.'),
    icon: Keyboard,
    group: 'interface',
    entries: [{ title: t('Keyboard Shortcuts'), keywords: ['keybindings', 'keys', 'hotkeys', 'shortcut'] }]
  },
  {
    id: 'hosts',
    title: t('Hosts'),
    description: t('This computer, WSL distros and SSH hosts: connection state and per-host settings.'),
    icon: Server,
    group: 'remote',
    entries: [
      { title: t('Connection'), keywords: ['daemon', 'wsl', 'ssh', 'remote', 'tunnel', 'connected', 'offline'] },
      { title: t('Default shell'), keywords: ['shell'] },
      { title: t('Delete merged worktrees'), keywords: ['worktree', 'cleanup', 'merged', 'disk', 'space'] },
      { title: t('Free space in idle worktrees'), keywords: ['worktree', 'cleanup', 'node_modules', 'target', 'disk', 'space'] }
    ]
  },
  {
    id: 'relay',
    title: t('Zomfy Relay'),
    description: t('Your own Cloudflare Worker for the phone app and the Master’s sources: pairing, the features you use, and what each needs.'),
    icon: Cloud,
    group: 'remote',
    entries: [
      { title: t('Status'), keywords: ['relay', 'cloudflare', 'worker', 'pair', 'setup code', 'unpair', 'health'] },
      { title: t('Features'), keywords: ['phone', 'discord', 'slack', 'github', 'linear', 'webhook', 'secrets', 'FEATURES', 'interactions'] },
      { title: t('Set up with an agent'), keywords: ['deploy', 'cloudflare', 'wrangler', 'mcp', 'plugin', 'agent', 'setup'] }
    ]
  },
  {
    id: 'master',
    title: t('Master'),
    description: t('The Master: its name, agent, files, who can ask, schedules and pause. The relay that carries its sources is in Zomfy Relay.'),
    icon: Crown,
    group: 'remote',
    entries: [
      { title: t('Relay'), keywords: ['relay', 'cloudflare', 'worker', 'pair'] },
      { title: t('Who can ask'), keywords: ['master', 'instructions', 'memory', 'who can ask', 'pause', 'schedule', 'trigger'] }
    ]
  },
  {
    id: 'devices',
    title: t('Devices'),
    description: t('Pair an Android phone with this computer, and revoke phones you no longer use.'),
    icon: Smartphone,
    group: 'remote',
    entries: [
      { title: t('Let phones connect'), keywords: ['phone', 'android', 'mobile', 'lan', 'tailscale', 'listener', 'port'] },
      { title: t('Pair a phone'), keywords: ['pair', 'qr', 'phone', 'android', 'link'] },
      { title: t('Paired phones'), keywords: ['revoke', 'unpair', 'phone', 'device'] }
    ]
  }
]

/** The agent whose own setting a search finds first; null when it finds none, or no search runs. */
export function searchedAgent(query: string): ChatAgentId | null {
  if (!query.trim()) return null
  const agents = SETTINGS_SECTIONS.find((s) => s.id === 'agents')?.entries ?? []
  return agents.find((entry) => entry.agent && matchesSettingsSearch(query, entry))?.agent ?? null
}

function normalize(text: string): string {
  return text.toLowerCase().trim()
}

/** Orca's settings search: every word of the query must appear in the title, description or keywords. */
export function matchesSettingsSearch(query: string, entry: SettingsSearchEntry): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = normalize([entry.title, entry.description ?? '', ...(entry.keywords ?? [])].join(' '))
  return words.every((word) => haystack.includes(word))
}

export function sectionMatchesSearch(query: string, section: SettingsNavSection): boolean {
  return (
    matchesSettingsSearch(query, { title: section.title, description: section.description }) ||
    section.entries.some((entry) => matchesSettingsSearch(query, entry))
  )
}

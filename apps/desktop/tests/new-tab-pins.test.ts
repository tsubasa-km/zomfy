import { expect, test } from 'bun:test'
import { DEFAULT_NEW_TAB_PINS, defaultTerminalFolder, dropTerminalAgentPins, migratePins, parsePin, parseShellPin, shellPin, togglePin, unpin } from '../src/lib/new-tab-pins.ts'
import { DEFAULT_SETTINGS, migrateSettings } from '../src/stores/settings-store.ts'

test('a window starts with the default terminal pinned', () => {
  expect(DEFAULT_NEW_TAB_PINS).toEqual(['shell:default'])
  expect(DEFAULT_SETTINGS.newTabPins).toEqual(['shell:default'])
})

test('a saved Terminal pin becomes the default terminal once, keeping its place', () => {
  expect(migratePins(['chat:codex', 'terminal', 'browser'])).toEqual(['chat:codex', 'shell:default', 'browser'])
  expect(migratePins(['terminal', 'shell:default'])).toEqual(['shell:default'])
  expect(migrateSettings({ settingsRevision: 1, newTabPins: ['terminal', 'browser'] }).newTabPins).toEqual(['shell:default', 'browser'])
  // Already moved: a pin named `terminal` later is left alone.
  expect(migrateSettings({ settingsRevision: 2, newTabPins: ['terminal'] }).newTabPins).toEqual(['terminal'])
})

test('the pins of the terminal agent leaves are dropped once, the others kept in order', () => {
  const saved = ['agent:claude', 'chat:codex', 'prompt:codex', 'shell:default', 'refresh-agents', 'command:agent:x']
  expect(dropTerminalAgentPins(saved)).toEqual(['chat:codex', 'shell:default', 'command:agent:x'])
  expect(migrateSettings({ settingsRevision: 4, newTabPins: saved }).newTabPins).toEqual(['chat:codex', 'shell:default', 'command:agent:x'])
  // Already dropped: nothing is read from those ids again.
  expect(migrateSettings({ settingsRevision: 5, newTabPins: ['agent:claude'] }).newTabPins).toEqual(['agent:claude'])
})

test('a shell pin names its host and shell, a WSL host with its colon included', () => {
  const pin = shellPin('wsl:Ubuntu', 'login')
  expect(pin).toBe('shell:wsl%3AUbuntu:login')
  expect(parsePin(pin)).toEqual({ kind: 'shell', key: 'wsl%3AUbuntu:login' })
  expect(parseShellPin(parsePin(pin).key)).toEqual({ hostId: 'wsl:Ubuntu', shellId: 'login' })
  expect(parseShellPin('default')).toBe('default')
})

test('pinning adds at the end, in pin order; pinning again unpins', () => {
  let pins = togglePin(['terminal'], 'chat:codex')
  pins = togglePin(pins, 'workflow:w1')
  expect(pins).toEqual(['terminal', 'chat:codex', 'workflow:w1'])
  expect(togglePin(pins, 'chat:codex')).toEqual(['terminal', 'workflow:w1'])
  expect(unpin(pins, 'terminal')).toEqual(['chat:codex', 'workflow:w1'])
  expect(unpin(pins, 'missing')).toEqual(pins)
})

test('a pin id names its kind and key; panel ids stay whole', () => {
  expect(parsePin('terminal')).toEqual({ kind: 'shell', key: 'default' })
  expect(parsePin('shell:default')).toEqual({ kind: 'shell', key: 'default' })
  expect(parsePin('ssh-connections')).toEqual({ kind: 'action', key: 'ssh-connections' })
  expect(parsePin('terminal-dialog')).toEqual({ kind: 'action', key: 'terminal-dialog' })
  expect(parsePin('browser')).toEqual({ kind: 'browser', key: '' })
  expect(parsePin('chat:codex')).toEqual({ kind: 'chat', key: 'codex' })
  expect(parsePin('command:a:b')).toEqual({ kind: 'command', key: 'a:b' })
  expect(parsePin('workflow:w1')).toEqual({ kind: 'workflow', key: 'w1' })
  expect(parsePin('ssh:s1')).toEqual({ kind: 'ssh', key: 's1' })
  expect(parsePin('panel:explorer')).toEqual({ kind: 'panel', key: 'panel:explorer' })
  expect(parsePin('plugin:x')).toEqual({ kind: 'panel', key: 'plugin:x' })
})

test('a new terminal defaults to the current workspace, else the host’s first project checkout', () => {
  const folders = [
    { id: 'scratch', hostId: 'local', projectId: null, isPrimary: false, scratch: true },
    { id: 'wt', hostId: 'local', projectId: 'p', isPrimary: false },
    { id: 'main', hostId: 'local', projectId: 'p', isPrimary: true },
    { id: 'remote-wt', hostId: 'wsl', projectId: 'q', isPrimary: false }
  ]
  expect(defaultTerminalFolder(folders, 'local', 'wt')).toBe('wt')
  expect(defaultTerminalFolder(folders, 'local', 'remote-wt')).toBe('main')
  expect(defaultTerminalFolder(folders, 'wsl', 'wt')).toBe('remote-wt')
  expect(defaultTerminalFolder(folders, 'ssh', 'wt')).toBeNull()
})

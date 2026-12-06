import { expect, test } from 'bun:test'
import { migrateSettings, SETTINGS_REVISION } from '../src/stores/settings-store.ts'

// The pane-side names (plan leaf V1): a setting stored under its old name moves once to the new one.

test("the floating panel's settings move from their workspace names, which go", () => {
  expect(migrateSettings({ settingsRevision: 3, floatingWorkspaceEnabled: false, floatingWorkspaceTriggerLocation: 'floating' })).toEqual({
    settingsRevision: SETTINGS_REVISION,
    floatingPaneEnabled: false,
    floatingPaneTriggerLocation: 'floating'
  })
})

test('a new name already saved is kept over the old one', () => {
  expect(migrateSettings({ settingsRevision: 3, floatingWorkspaceEnabled: false, floatingPaneEnabled: true })).toEqual({ settingsRevision: SETTINGS_REVISION, floatingPaneEnabled: true })
})

import { expect, test } from 'bun:test'
import type { ProjectThreadCatalog } from '@zomfy/protocol'
import { AGENT_DEFAULTS, saveAgentDefaults, unavailableThreadOptions } from '../src/features/project-thread-defaults/model/thread-defaults'

test('clearing one agent leaves the other agent’s project default intact', () => {
  const claude = { model: null, effort: 'high' }
  const codex = { model: 'second-model', effort: null }
  const defaults = saveAgentDefaults({ claude }, 'codex', codex)
  expect(defaults).toEqual({ claude, codex })
  expect(saveAgentDefaults(defaults, 'claude', AGENT_DEFAULTS)).toEqual({ codex })
  expect(saveAgentDefaults(defaults, 'codex', AGENT_DEFAULTS)).toEqual({ claude })
  // A Fast-mode-only default is kept, like a model-only one (docs/specs/codex-fast-mode.md).
  const fastOnly = { model: null, effort: null, fastMode: 'on' }
  expect(saveAgentDefaults({}, 'codex', fastOnly)).toEqual({ codex: fastOnly })
  expect(saveAgentDefaults({ codex: fastOnly }, 'codex', AGENT_DEFAULTS)).toEqual({})
})

test('the starting model and its advertised effort are checked independently', () => {
  const model = { value: 'available', name: 'Available' }
  const catalog: ProjectThreadCatalog = {
    model, models: [model], efforts: [{ value: 'low', name: 'Low' }], defaultEffort: 'low'
  }
  expect(unavailableThreadOptions({ model: 'available', effort: 'high' }, catalog)).toEqual({ model: false, effort: true, fastMode: false })
  expect(unavailableThreadOptions({ model: 'retired', effort: null }, catalog)).toEqual({ model: true, effort: false, fastMode: false })
  expect(unavailableThreadOptions(AGENT_DEFAULTS, catalog)).toEqual({ model: false, effort: false, fastMode: false })
  // Fast mode is unavailable when the model offers none, available when it does.
  expect(unavailableThreadOptions({ model: null, effort: null, fastMode: 'on' }, catalog).fastMode).toBe(true)
  const fastCatalog: ProjectThreadCatalog = {
    ...catalog,
    fastModes: [{ value: 'off', name: 'Off' }, { value: 'on', name: 'On' }],
    defaultFastMode: 'off'
  }
  expect(unavailableThreadOptions({ model: null, effort: null, fastMode: 'on' }, fastCatalog)).toEqual({ model: false, effort: false, fastMode: false })
})

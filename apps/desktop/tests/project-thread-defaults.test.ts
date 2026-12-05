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
})

test('the starting model and its advertised effort are checked independently', () => {
  const model = { value: 'available', name: 'Available' }
  const catalog: ProjectThreadCatalog = {
    model, models: [model], efforts: [{ value: 'low', name: 'Low' }], defaultEffort: 'low'
  }
  expect(unavailableThreadOptions({ model: 'available', effort: 'high' }, catalog)).toEqual({ model: false, effort: true })
  expect(unavailableThreadOptions({ model: 'retired', effort: null }, catalog)).toEqual({ model: true, effort: false })
  expect(unavailableThreadOptions(AGENT_DEFAULTS, catalog)).toEqual({ model: false, effort: false })
})

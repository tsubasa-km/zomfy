import { expect, test } from 'bun:test'
import {
  COMMAND_CODE_ACP_PROBE,
  canonicalCommandCodeModelId,
  commandCodeBinaries,
  commandCodeThreadOptions,
  parseCommandCodeModelList,
  resolveCommandCodeDefaultModel
} from './chat-agent-launch-specs.ts'

// Command Code's binary names and ACP probe (docs/specs/command-code-agent.md): one npm program
// under four names, of which bare `cmd` is cmd.exe on native Windows.

test('native Windows leads with cmdc and never probes cmd.exe; other hosts lead with cmd', () => {
  expect(commandCodeBinaries('win32')).toEqual(['cmdc', 'command-code', 'commandcode'])
  expect(commandCodeBinaries('win32')).not.toContain('cmd')
  for (const platform of ['linux', 'darwin']) {
    expect(commandCodeBinaries(platform)).toEqual(['cmd', 'command-code', 'commandcode'])
  }
})

test('the ACP probe matches how command-code 1.96.1 lists its acp subcommand', () => {
  const helpLine = '  cmd acp                     Run as an ACP agent over stdio (for Zed, etc.)'
  expect(COMMAND_CODE_ACP_PROBE.test(helpLine)).toBe(true)
  expect(COMMAND_CODE_ACP_PROBE.test('  cmdc acp                    Run as an ACP agent over stdio')).toBe(true)
  expect(COMMAND_CODE_ACP_PROBE.test('  cmd login                   Login with Command Code account')).toBe(false)
})

// Rows as `cmd --list-models` prints them (1.96.1, trimmed): headings and the header carry no
// two-space column gap, and the catalog default's description ends with `(default)`.
const LIST_MODELS_SAMPLE = `Available models  ·  115 models

Open Source

deepseek/deepseek-v4-pro                hybrid-attention long-context reasoning
deepseek/deepseek-v4.1-flash            V4.1 hybrid-attention reasoning with vision (default)
moonshotai/kimi-k3                      long-horizon coding & knowledge work with 1M context

Anthropic

claude-sonnet-5-5                       best combo of speed & intelligence (recommended)
claude-opus-5-5                         most intelligent Opus for agents and coding

Meta

meta/muse-ember-1.1:free                FREE multimodal reasoning for conversational and agentic work
zai-org/GLM-5.4                         flagship GLM for coding and agents with 1M context

Pass the full id, or just the short name after the last "/":
cmdc --model moonshotai/kimi-k3

Docs:  https://commandcode.ai/docs/reference/cli/models

Decision models (headless only)
typesafe/jev  typed questions in, probabilities out
`

test('the model list parses rows, skips headings, and finds the catalog default', () => {
  const list = parseCommandCodeModelList(LIST_MODELS_SAMPLE)
  expect(list.catalogDefaultId).toBe('deepseek/deepseek-v4.1-flash')
  expect(list.models.map((model) => model.id)).toEqual([
    'deepseek/deepseek-v4-pro',
    'deepseek/deepseek-v4.1-flash',
    'moonshotai/kimi-k3',
    'claude-sonnet-5-5',
    'claude-opus-5-5',
    'meta/muse-ember-1.1:free',
    'zai-org/GLM-5.4'
  ])
  expect(list.models[1]).toEqual({
    id: 'deepseek/deepseek-v4.1-flash',
    name: 'deepseek/deepseek-v4.1-flash',
    description: 'V4.1 hybrid-attention reasoning with vision'
  })
  expect(list.models[3]?.description).toBe('best combo of speed & intelligence (recommended)')
})

test('model ids canonicalize the ways Command Code accepts them', () => {
  const { models } = parseCommandCodeModelList(LIST_MODELS_SAMPLE)
  expect(canonicalCommandCodeModelId('claude-opus-5-5', models)).toBe('claude-opus-5-5')
  expect(canonicalCommandCodeModelId('ZAI-ORG/GLM-5.4', models)).toBe('zai-org/GLM-5.4')
  expect(canonicalCommandCodeModelId('glm-5.4', models)).toBe('zai-org/GLM-5.4')
  expect(canonicalCommandCodeModelId('nope/model-1', models)).toBeNull()
  const ambiguous = [
    { id: 'one/model-x', name: 'one/model-x', description: null },
    { id: 'two/model-x', name: 'two/model-x', description: null }
  ]
  expect(canonicalCommandCodeModelId('model-x', ambiguous)).toBeNull()
})

test("the effective default is the config's model canonicalized, else the catalog default", () => {
  const list = parseCommandCodeModelList(LIST_MODELS_SAMPLE)
  expect(resolveCommandCodeDefaultModel('meta/muse-ember-1.1:free', list)).toBe('meta/muse-ember-1.1:free')
  expect(resolveCommandCodeDefaultModel('KIMI-K3', list)).toBe('moonshotai/kimi-k3')
  expect(resolveCommandCodeDefaultModel(null, list)).toBe('deepseek/deepseek-v4.1-flash')
  expect(resolveCommandCodeDefaultModel('gone/model-9', list)).toBe('deepseek/deepseek-v4.1-flash')
})

test('a stored default becomes thread options only when it differs from the effective default', () => {
  const probe = {
    models: parseCommandCodeModelList(LIST_MODELS_SAMPLE).models,
    effectiveDefaultModel: 'meta/muse-ember-1.1:free'
  }
  expect(commandCodeThreadOptions(undefined, probe)).toBeUndefined()
  expect(commandCodeThreadOptions('META/MUSE-EMBER-1.1:FREE', probe)).toBeUndefined()
  expect(commandCodeThreadOptions('claude-opus-5-5', probe)).toEqual({ model: 'claude-opus-5-5', effort: null })
  expect(commandCodeThreadOptions('gone/model-9', probe)).toBeUndefined()
})

import { expect, test } from 'bun:test'
import type { ChatAgentInfo, QuickCommand } from '@zomfy/protocol'
import { quickCommandBlock } from '../src/lib/quick-commands.ts'

// docs/specs/agents-only-as-chats.md: an agent quick command runs only with one of Zomfy's chat
// agents, not a guarded one, that its host can run now; anything else is greyed with the reason.

const scope = { type: 'global' } as const
const agentCommand = (agent: string): QuickCommand => ({ id: 'q', label: 'Q', scope, action: 'agent-prompt', agent, prompt: 'hi' })
const info = (id: ChatAgentInfo['id'], status: ChatAgentInfo['status'], detail: string | null = null): ChatAgentInfo => ({
  id,
  label: id,
  status,
  detail,
  accountVariable: null,
  command: null,
  envNames: []
})

test('a terminal command and a ready chat agent run', () => {
  expect(quickCommandBlock({ id: 't', label: 'T', scope, action: 'terminal-command', command: 'ls', appendEnter: true }, [])).toBeNull()
  expect(quickCommandBlock(agentCommand('codex'), [info('codex', 'ready')])).toBeNull()
  // A host not heard from yet blocks nothing.
  expect(quickCommandBlock(agentCommand('claude'), [])).toBeNull()
})

test('an agent that is not a chat agent is blocked with a reason; Antigravity ready runs', () => {
  expect(quickCommandBlock(agentCommand('aider'), [])).toContain('aider')
  expect(quickCommandBlock(agentCommand('antigravity'), [info('antigravity', 'ready')])).toBeNull()
})

test('a chat agent the host cannot run now is blocked with the host’s reason', () => {
  expect(quickCommandBlock(agentCommand('gemini'), [info('gemini', 'missing', 'gemini is not on PATH')])).toBe('gemini is not on PATH')
  expect(quickCommandBlock(agentCommand('gemini'), [info('gemini', 'missing')])).not.toBeNull()
})

import { expect, test } from 'bun:test'
import type * as acp from '@agentclientprotocol/sdk'
import { conversationMessages } from './conversation-messages.ts'

const said = (sessionUpdate: 'user_message_chunk' | 'agent_message_chunk', text: string) =>
  ({ sessionUpdate, content: { type: 'text', text } }) as acp.SessionUpdate

test("a turn's next steps are told in words, so the answer to them still makes sense", () => {
  const messages = conversationMessages([
    said('user_message_chunk', 'Fix it'),
    said('agent_message_chunk', 'Fixed.'),
    { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Read' } as acp.SessionUpdate,
    said('agent_message_chunk', '```next-steps\nask: Ship?\n'),
    said('agent_message_chunk', 'options: [Yes, No]\n```'),
    said('user_message_chunk', 'Yes')
  ])
  expect(messages.map((m) => m.text)).toEqual(['Fix it', 'Fixed.\n\nNext steps: asks: Ship? (Yes / No)', 'Yes'])
})

test("a block ending an earlier reply of the turn is its next steps, told after the turn's last words", () => {
  const messages = conversationMessages([
    said('user_message_chunk', 'Fix it'),
    said('agent_message_chunk', 'Fixed.\n\n```next-steps\nask: Ship?\noptions: [Yes, No]\n```'),
    { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Read' } as acp.SessionUpdate,
    said('agent_message_chunk', 'The build passed too.')
  ])
  expect(messages.map((m) => m.text)).toEqual(['Fix it', 'Fixed.\n\nThe build passed too.\n\nNext steps: asks: Ship? (Yes / No)'])
})

import { describe, expect, mock, test } from 'bun:test'
import { splitNextSteps } from '@zomfy/protocol'
import { renderToStaticMarkup } from 'react-dom/server'

// The card alone: Markdown and the Inbox bring in the whole app, which needs a window.
mock.module('@/components/native-chat/NativeChatMarkdown', () => ({ NativeChatMarkdown: ({ content }: { content: string }) => <p>{content}</p> }))
mock.module('@/stores/inbox-store', () => ({ openInboxTodos: () => undefined, useInbox: (pick: (s: { todos: never[] }) => unknown) => pick({ todos: [] }) }))
const glow = { ...(await import('../src/components/native-chat/composer-waiting-glow.ts')) }
mock.module('@/components/native-chat/composer-waiting-glow', () => ({ ...glow, useWaitingGlow: () => undefined }))
const { NativeChatNextStepsCard, stepFollowUp } = await import('../src/components/native-chat/NativeChatNextStepsCard.tsx')

const draw = (yaml: string, followUp?: string): string => {
  const card = splitNextSteps('```next-steps\n' + yaml + '\n```').nextSteps!
  const actions = { agentName: 'Claude', onFollowUp: () => undefined, onAddTodo: async () => undefined }
  return renderToStaticMarkup(<NativeChatNextStepsCard row={{ kind: 'next-steps', card, ...(followUp !== undefined ? { followUp } : {}) }} rowKey="r" actions={actions} />)
}

describe('the Next steps card', () => {
  test("shows the person's actions, a command, the question's buttons and the agent's steps", () => {
    const html = draw('you:\n  - Try it\n  - text: Install\n    run: Get-Date\nagent: Watch CI\nask: Ship?\noptions: [Yes, No]')
    expect(html).toContain('data-next-steps-for="person"')
    expect(html.match(/data-next-step-todo="not-added"/g)).toHaveLength(2)
    expect(html).toContain('data-next-step-command="powershell"')
    expect(html).toContain('data-next-steps-question')
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(2)
    expect(html).toContain('data-next-steps-agent')
    // The person has the next move: the agent's step is not offered.
    expect(html).not.toContain('data-next-step-ask')
    expect(html).not.toMatch(/<h[1-6]/)
  })

  test('marks the answer that was given', () => {
    const html = draw('ask: Ship?\noptions: [Yes, No]', 'Yes')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
  })

  test('steps back when only the agent goes on, and offers its step', () => {
    const html = draw('agent: Watch CI')
    expect(html).toContain('data-next-steps-for="agent"')
    expect(html).toContain('data-next-step-ask')
    expect(stepFollowUp('Watch CI')).toContain('Watch CI')
  })
})

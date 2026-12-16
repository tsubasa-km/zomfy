import { expect, test } from 'bun:test'
import { ComputerMcpServer } from './computer-mcp-server.ts'
import type { ComputerUse } from './computer-use.ts'
import { CHAT_META, MCP_TOOL_APPROVAL_META } from '@zomfy/protocol'

// docs/specs/computer-use.md, "The computer-use server": each chat with computer use on gets one
// more MCP server, the way it gets the harness server.

function fakeService(on: boolean) {
  const calls: { sessionId: string; tool: string; args: Record<string, unknown> }[] = []
  const service = {
    enabledFor: () => on,
    readsFreely: (_id: string, tool: string) => on && tool === 'zoom',
    offeredTools: async () => [{ name: 'click', inputSchema: { type: 'object' } }],
    call: async (sessionId: string, tool: string, args: Record<string, unknown>) => {
      calls.push({ sessionId, tool, args })
      return { content: [{ type: 'text', text: 'done' }] }
    },
  } as unknown as ComputerUse
  return { service, calls }
}

function server(on: boolean) {
  const s = new ComputerMcpServer()
  const fake = fakeService(on)
  s.setBaseUrl('http://127.0.0.1:9')
  s.serve(fake.service)
  return { s, calls: fake.calls }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
const post = (s: ComputerMcpServer, token: string, body: unknown) =>
  s.handleHttp(new Request('http://127.0.0.1:9/mcp/computer', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }))

test('a chat with computer use off gets no server', () => {
  const { s } = server(false)
  expect(s.claudeServers('s1')).toEqual({})
  expect(s.acpServers('s1', {})).toEqual([])
})

test('Claude gets an HTTP server and ACP agents HTTP or the stdio bridge, all with the chat token', () => {
  const { s } = server(true)
  const claude = s.claudeServers('s1').computer!
  expect(claude.url).toBe('http://127.0.0.1:9/mcp/computer')
  const token = claude.headers.Authorization!
  const http: unknown[] = s.acpServers('s1', { mcpCapabilities: { http: true } })
  expect(http).toEqual([{ type: 'http', name: 'computer', url: 'http://127.0.0.1:9/mcp/computer', headers: [{ name: 'Authorization', value: token }] }])
  const bridge = s.acpServers('s1', {})[0] as unknown as { args: string[]; env: { name: string; value: string }[] }
  expect(bridge.args.slice(-2)).toEqual(['--mcp-bridge', 'http://127.0.0.1:9/mcp/computer'])
  expect(`Bearer ${bridge.env[0]!.value}`).toBe(token)
})

test('the endpoint answers only a chat token, lists the tools and routes calls to the chat', async () => {
  const { s, calls } = server(true)
  const token = s.claudeServers('s1').computer!.headers.Authorization!.replace('Bearer ', '')
  expect((await post(s, 'nope', { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status).toBe(401)
  const init: Json = await (await post(s, token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json()
  expect(init.result.serverInfo.name).toBe('zomfy-computer')
  const list: Json = await (await post(s, token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()
  expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(['click'])
  const call: Json = await (await post(s, token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'click', arguments: { x: 1 } } })).json()
  expect(call.result.content[0].text).toBe('done')
  expect(calls).toEqual([{ sessionId: 's1', tool: 'click', args: { x: 1 } }])
  expect((await post(s, token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
})

test("an agent's ask about a free look is answered, from Claude and from MCP approvals; no other is", () => {
  const { s } = server(true)
  const claude = (name: string): Json => ({ sessionId: 's1', options: [], toolCall: { toolCallId: 't', _meta: { [CHAT_META.toolName]: name } } })
  const mcp = (name: string, tool: string): Json => ({ sessionId: 's1', options: [], toolCall: { toolCallId: 't' }, _meta: { [MCP_TOOL_APPROVAL_META]: { server: name, tool } } })
  expect(s.readAllowed(claude('mcp__computer__zoom'))).toBe(true)
  expect(s.readAllowed(mcp('computer', 'zoom'))).toBe(true)
  for (const other of [claude('mcp__computer__click'), claude('mcp__other__zoom'), claude('zoom'), mcp('other', 'zoom'), mcp('computer', 'click')]) expect(s.readAllowed(other)).toBe(false)
  expect(server(false).s.readAllowed(claude('mcp__computer__zoom'))).toBe(false)
})

// The MCP servers a chat's agent starts with, in each agent's shape: the connectors the chat was
// started with (docs/specs/relay-settings.md, Claude only), Zomfy's harness server, and the
// `computer` server while computer use is on for the chat (docs/specs/computer-use.md).

import type * as acp from "@agentclientprotocol/sdk";
import type { ChatConnectorPreset } from "@zomfy/protocol";
import { presetMcpServers } from "./connector-presets.ts";
import { managerMcp } from "./manager-mcp-server.ts";
import { computerMcp } from "./contexts/computer-use/index.ts";

/** Claude Agent SDK `mcpServers`; `harnessUpFront` loads the harness tools without tool search. */
export function claudeChatServers(session: { id: string; connectors?: ChatConnectorPreset[] }, harnessUpFront: boolean) {
  return {
    ...presetMcpServers(session.connectors),
    ...managerMcp.claudeServers(session.id, harnessUpFront),
    ...computerMcp.claudeServers(session.id),
  };
}

/** ACP `session/new` servers (Codex Direct takes the same list), with a workflow step's own. */
export function acpChatServers(sessionId: string, capabilities: acp.AgentCapabilities, stepServers: acp.McpServer[]): acp.McpServer[] {
  return [...managerMcp.acpServers(sessionId, capabilities), ...computerMcp.acpServers(sessionId, capabilities), ...stepServers];
}

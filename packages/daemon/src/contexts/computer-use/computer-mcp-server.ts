// The `computer` MCP server: Streamable HTTP on the daemon's port (POST /mcp/computer, JSON replies
// only), one bearer token per chat, as the harness server does (manager-mcp-server.ts). Agents get it
// the same way: Claude as an HTTP server, ACP agents and Codex as HTTP or through the stdio bridge.
// Each call goes to ComputerUse, which checks it against what the person gave the chat to act in.

import type * as acp from "@agentclientprotocol/sdk";
import { CHAT_META, COMPUTER_MCP_SERVER_NAME, MCP_TOOL_APPROVAL_META, type McpToolApproval } from "@zomfy/protocol";
import { daemonEntryArgs } from "../../manager-mcp-server.ts";
import type { ComputerUse } from "./computer-use.ts";

export const COMPUTER_MCP_PATH = `/mcp/${COMPUTER_MCP_SERVER_NAME}`;
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
/** A card can wait for the person; the agent's MCP client must not time the call out first. */
const CALL_TIMEOUT_MS = 35 * 60_000;

const INSTRUCTIONS =
  "Acts in one desktop window, the one the person picked for this chat, or, where the person gave this chat the whole screen, in any " +
  "window list_windows shows. Read a window with get_window_state, then act on it. get_desktop_state shows the whole screen, where the " +
  "person gave it; it is for looking only, and screen coordinates are refused. Zomfy's own windows and elevated ones are never available. " +
  "Actions run in the background; when one returns " +
  "background_unavailable you may retry it with delivery_mode \"foreground\", which asks the person first.";

interface JsonRpcMessage {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export class ComputerMcpServer {
  private baseUrl: string | null = null;
  private service: ComputerUse | null = null;
  private readonly tokens = new Map<string, string>();
  private readonly tokenBySession = new Map<string, string>();

  setBaseUrl(url: string): void {
    this.baseUrl = url;
  }

  serve(service: ComputerUse): void {
    this.service = service;
  }

  private endpointFor(sessionId: string): { url: string; token: string } | null {
    if (!this.baseUrl || !this.service?.enabledFor(sessionId)) return null;
    let token = this.tokenBySession.get(sessionId);
    if (!token) {
      token = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("hex");
      this.tokenBySession.set(sessionId, token);
      this.tokens.set(token, sessionId);
    }
    return { url: `${this.baseUrl}${COMPUTER_MCP_PATH}`, token };
  }

  /** Claude Agent SDK `mcpServers` entry; empty while computer use is off for the chat. */
  claudeServers(sessionId: string): Record<string, { type: "http"; url: string; headers: Record<string, string>; timeout: number }> {
    const endpoint = this.endpointFor(sessionId);
    if (!endpoint) return {};
    return {
      [COMPUTER_MCP_SERVER_NAME]: { type: "http", url: endpoint.url, headers: { Authorization: `Bearer ${endpoint.token}` }, timeout: CALL_TIMEOUT_MS },
    };
  }

  /** ACP `session/new` entry: HTTP when the agent takes it, else the stdio bridge to the same endpoint. */
  acpServers(sessionId: string, capabilities: acp.AgentCapabilities): acp.McpServer[] {
    const endpoint = this.endpointFor(sessionId);
    if (!endpoint) return [];
    if (capabilities.mcpCapabilities?.http)
      return [{ type: "http", name: COMPUTER_MCP_SERVER_NAME, url: endpoint.url, headers: [{ name: "Authorization", value: `Bearer ${endpoint.token}` }] }];
    return [
      {
        name: COMPUTER_MCP_SERVER_NAME,
        command: process.execPath,
        args: [...daemonEntryArgs(), "--mcp-bridge", endpoint.url],
        env: [{ name: "HARNESS_MCP_TOKEN", value: endpoint.token }],
      },
    ];
  }

  /** An agent's ask about a look at the screen, in a chat the person gave the whole screen: answered without them. */
  readAllowed(request: acp.RequestPermissionRequest): boolean {
    const mcp = request._meta?.[MCP_TOOL_APPROVAL_META] as McpToolApproval | undefined;
    const claude = String(request.toolCall._meta?.[CHAT_META.toolName] ?? "");
    const prefix = `mcp__${COMPUTER_MCP_SERVER_NAME}__`;
    const tool = mcp ? (mcp.server === COMPUTER_MCP_SERVER_NAME ? mcp.tool : null) : claude.startsWith(prefix) ? claude.slice(prefix.length) : null;
    return !!tool && this.service?.readsFreely(request.sessionId, tool) === true;
  }

  async handleHttp(req: Request): Promise<Response> {
    const auth = req.headers.get("authorization") ?? "";
    const sessionId = this.tokens.get(auth.replace(/^Bearer\s+/i, ""));
    if (!sessionId) return new Response("unauthorized", { status: 401 });
    if (req.method === "DELETE") return new Response(null, { status: 200 });
    if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: { Allow: "POST" } });
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return Response.json(rpcError(null, -32700, "Parse error"), { status: 400 });
    }
    const messages = (Array.isArray(body) ? body : [body]) as JsonRpcMessage[];
    const replies = (await Promise.all(messages.map((m) => this.handleMessage(sessionId, m)))).filter((r): r is object => r !== null);
    if (replies.length === 0) return new Response(null, { status: 202 });
    return Response.json(Array.isArray(body) ? replies : replies[0]);
  }

  private async handleMessage(sessionId: string, message: JsonRpcMessage): Promise<object | null> {
    if (message.id === undefined || message.id === null || !message.method) return null;
    const id = message.id;
    switch (message.method) {
      case "initialize": {
        const asked = String(message.params?.protocolVersion ?? "");
        return rpcResult(id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "zomfy-computer", version: "0.0.1" },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list": {
        const tools = this.service?.enabledFor(sessionId) ? await this.service.offeredTools().catch(() => []) : [];
        return rpcResult(id, { tools });
      }
      case "tools/call": {
        const params = message.params ?? {};
        const name = String(params.name ?? "");
        const args = (typeof params.arguments === "object" && params.arguments !== null ? params.arguments : {}) as Record<string, unknown>;
        if (!this.service) return rpcResult(id, { content: [{ type: "text", text: "Computer use is not available on this daemon." }], isError: true });
        return rpcResult(id, await this.service.call(sessionId, name, args));
      }
      default:
        return rpcError(id, -32601, `Method not found: ${message.method}`);
    }
  }
}

function rpcResult(id: string | number, result: unknown): object {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id: string | number | null, code: number, message: string): object {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export const computerMcp = new ComputerMcpServer();

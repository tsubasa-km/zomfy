import type * as acp from "@agentclientprotocol/sdk";
import type { StepOptions } from "./claude-turn.ts";

/**
 * A step's stdio MCP servers in ACP's shape. On Windows anything but a program (npx is npx.cmd) only
 * starts through cmd; `PATH` is the host's full one, which the daemon's own may lack.
 */
export function acpStdioServers(servers: StepOptions["mcpServers"], PATH: string): acp.McpServer[] {
  return Object.entries(servers ?? {}).flatMap(([name, server]): acp.McpServer[] => {
    if (!("command" in server) || (server.type && server.type !== "stdio")) return [];
    const args = server.args ?? [];
    const env = Object.entries(server.env ?? {}).map(([key, value]) => ({ name: key, value }));
    const program = process.platform === "win32" && /\.exe$/i.test(Bun.which(server.command, { PATH }) ?? server.command);
    return [process.platform === "win32" && !program ? { name, command: "cmd.exe", args: ["/d", "/c", server.command, ...args], env } : { name, command: server.command, args, env }];
  });
}

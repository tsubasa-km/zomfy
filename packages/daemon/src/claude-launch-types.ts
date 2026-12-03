// What the rest of the daemon tells the Claude adapter about a turn's MCP servers and structured
// output, in Zomfy's own types. The adapter (claude-turn.ts, claude-control.ts) hands them to the Agent
// SDK, whose types stay inside it (rule R3, docs/refactor/rules.md).

/** An MCP server Claude starts as a process. */
export interface StdioMcpServerLaunch {
  type?: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** An MCP server Claude reaches over HTTP. */
export interface HttpMcpServerLaunch {
  type: "http";
  url: string;
  headers?: Record<string, string>;
  /** Per-call timeout in milliseconds. */
  timeout?: number;
  /** Load the server's tools up front instead of behind tool search. */
  alwaysLoad?: boolean;
}

export type McpServerLaunch = StdioMcpServerLaunch | HttpMcpServerLaunch;

/** MCP servers by the name Claude knows them under. */
export type McpServerLaunches = Record<string, McpServerLaunch>;

/** Ask the turn for a result that matches a JSON schema. */
export interface StructuredOutput {
  type: "json_schema";
  schema: Record<string, unknown>;
}

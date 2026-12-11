// The computer-use context (docs/specs/computer-use.md): agents act in one picked desktop window
// through a pinned Cua Driver, behind the daemon's `computer` MCP server.
export { registerComputerUseHandlers } from "./handlers.ts";
export { COMPUTER_MCP_PATH, computerMcp } from "./computer-mcp-server.ts";

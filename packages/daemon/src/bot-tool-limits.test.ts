import { describe, expect, test } from "bun:test";
import { botToolRefusal } from "./bot-tool-limits.ts";
import { managerMcp } from "./manager-mcp-server.ts";

// Bots never create or move projects (docs/specs/master/overview.md).

describe("a bot's chat and the project tools", () => {
  test("a bot chat is refused add_project, relocate_project and move_chat, and nothing else", () => {
    const bot = { origin: "bot" };
    for (const tool of ["add_project", "relocate_project", "move_chat"] as const) expect(botToolRefusal(bot, tool)).toContain("does not create or move projects");
    for (const tool of ["create_session", "create_worktree", "send_prompt", "list_projects"] as const) expect(botToolRefusal(bot, tool)).toBeNull();
  });

  test("other chats keep every tool", () => {
    expect(botToolRefusal({}, "add_project")).toBeNull();
    expect(botToolRefusal({ origin: "workflow" }, "move_chat")).toBeNull();
    expect(botToolRefusal(undefined, "relocate_project")).toBeNull();
  });

  test("the harness MCP server leaves the tools out of a bot chat's list and answers a call with the reason", async () => {
    managerMcp.setBaseUrl("http://127.0.0.1:1");
    const calls: string[] = [];
    managerMcp.setRoute(async (_caller, tool) => {
      calls.push(tool);
      return { result: "ran" };
    });
    const origins: Record<string, string | undefined> = { "s-bot": "bot", "s-own": undefined };
    managerMcp.setToolRefusal((sessionId, tool) => botToolRefusal({ origin: origins[sessionId] }, tool));
    const rpc = async (sessionId: string, method: string, params: object = {}) => {
      const { token } = managerMcp.endpointFor(sessionId)!;
      const res = await managerMcp.handleHttp(
        new Request("http://127.0.0.1:1/mcp", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        }),
      );
      return ((await res.json()) as { result: Record<string, unknown> }).result;
    };
    const names = async (sessionId: string) => ((await rpc(sessionId, "tools/list")).tools as { name: string }[]).map((t) => t.name);
    try {
      expect(await names("s-own")).toContain("add_project");
      expect(await names("s-bot")).not.toContain("add_project");
      expect(await names("s-bot")).not.toContain("move_chat");
      expect(await names("s-bot")).toContain("create_session");

      const refused = await rpc("s-bot", "tools/call", { name: "add_project", arguments: { path: "/tmp/x" } });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toContain("does not create or move projects");
      expect(calls).toEqual([]);
    } finally {
      managerMcp.setToolRefusal(() => null);
      managerMcp.forgetSession("s-bot");
      managerMcp.forgetSession("s-own");
    }
  });
});

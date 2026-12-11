import { workflowPermissionMode, type ChatAgentId, type ChatPermissionMode, type WorkflowNode, type WorkflowOutcome, type WorkflowRun, type WorkflowToolPolicy } from "@zomfy/protocol";
import { refuseUnattended } from "./chat-agent-launch-specs.ts";
import type { StepOptions } from "./claude-turn.ts";
import { verdictSchema } from "./workflow-verdict.ts";

// What a step's session runs with: its agent, its tools, its permission mode.

/** The agent a session step runs on when not Claude; steps run in the starting chat are always Claude. */
export function stepAgent(node: WorkflowNode): ChatAgentId | undefined {
  const agent = node.config.agent;
  return node.config.runBy !== "lead" && agent && agent !== "claude" ? agent : undefined;
}

/** A step's agent for a session about to start, refusing one only the person may start (refuseUnattended). */
export function startedStepAgent(node: WorkflowNode): { agent?: ChatAgentId } {
  const agent = stepAgent(node);
  refuseUnattended(agent, "workflows");
  return agent ? { agent } : {};
}

/** Claude's shell tool is PowerShell on Windows; a Bash(...) rule means the same command there. */
function withShellTwins(rules: string[]): string[] {
  if (process.platform !== "win32") return rules;
  return [...rules, ...rules.filter((r) => r.startsWith("Bash(")).map((r) => `PowerShell(${r.slice(5)}`)];
}

const PLAYWRIGHT_MCP = { type: "stdio" as const, command: "npx", args: ["-y", "@playwright/mcp@latest", "--headless"] };

/** Claude's own subagent tool; a step that spawns through the harness (and its cap) goes without it. */
const BUILTIN_SUBAGENT_TOOLS = ["Agent", "Task"];

/** A step's tool policy as the options its turn runs with. */
export function stepOptions(tools: WorkflowToolPolicy | undefined, outcomes: WorkflowOutcome[], spawns = false): StepOptions {
  const mcpServers: NonNullable<StepOptions["mcpServers"]> = {};
  const allowed: string[] = [];
  for (const server of tools?.mcp ?? []) {
    const name = server.name.trim() || server.preset || "server";
    if (server.preset === "playwright") {
      mcpServers[name] = PLAYWRIGHT_MCP;
      // Looking at the page is the point of giving a reviewer a browser; it should not ask each time.
      allowed.push(`mcp__${name}`);
    } else if (server.command?.trim()) {
      mcpServers[name] = { type: "stdio", command: server.command.trim(), args: server.args ?? [] };
    }
  }
  const deny = withShellTwins([
    ...(tools?.deny ?? []),
    ...(tools?.readOnly ? ["Edit", "Write", "NotebookEdit", "MultiEdit"] : []),
    ...(spawns ? BUILTIN_SUBAGENT_TOOLS : []),
  ]);
  const allow = withShellTwins([...allowed, ...(tools?.allow ?? [])]);
  return {
    ...(Object.keys(mcpServers).length > 0 ? { mcpServers } : {}),
    ...(tools?.strictMcp ? { strictMcpConfig: true } : {}),
    ...(tools?.skills ? { skills: tools.skills } : {}),
    ...(allow.length ? { allowedTools: allow } : {}),
    ...(deny.length ? { disallowedTools: deny } : {}),
    outputFormat: { type: "json_schema", schema: verdictSchema(outcomes) },
  };
}

/** The mode a step's chat starts in: the workflow's, except that a reviewer never edits unasked. */
export function stepPermissionMode(run: WorkflowRun, node: WorkflowNode): ChatPermissionMode {
  const mode = workflowPermissionMode(run.workflow);
  return node.kind === "review" && mode === "acceptEdits" ? "default" : mode;
}

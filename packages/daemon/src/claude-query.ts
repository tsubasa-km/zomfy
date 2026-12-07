import { query } from "@anthropic-ai/claude-agent-sdk";
import { requireClaudeExecutable } from "./claude-executable.ts";

// How a turn starts Claude: the Agent SDK, and the installed CLI it runs. One thing to replace, so a
// test that fakes the SDK's stream does not depend on whether Claude is installed.

const installed = { query, executable: requireClaudeExecutable };
export type ClaudeLauncher = typeof installed;

let launcher: ClaudeLauncher = installed;
export const claude = (): ClaudeLauncher => launcher;

/** Tests run turns against a fake SDK stream. */
export function useQueryForTests(fake: typeof query | null): void {
  launcher = fake ? { query: fake, executable: async () => "claude" } : installed;
}

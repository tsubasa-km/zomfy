import { CHAT_AGENT_NOTIFICATIONS, HARNESS_METHODS, isChatAgentId } from "@zomfy/protocol";
import { supportsDefaultModel, updateChatAgentLaunch } from "../chat-agent-launch-settings.ts";
import { withAgentModelCatalogs } from "../agent-model-catalog.ts";
import { checkUpdates, listChatAgents } from "../chat-agent-launch-specs.ts";
import { scheduleAgentUpdateChecks } from "../chat-agent-updates.ts";
import type { HandlerContext } from "./handler-context.ts";

export function registerChatAgentHandlers({ handle, broadcast }: HandlerContext): void {
  // Windows learn of a newer agent release without asking; the settings row says so.
  scheduleAgentUpdateChecks(async () => {
    if (await checkUpdates(true)) broadcast(CHAT_AGENT_NOTIFICATIONS.chatAgentsChanged, await withAgentModelCatalogs(await listChatAgents(false), false));
  });
  handle(HARNESS_METHODS.chatAgentsList, async (p) => withAgentModelCatalogs(await listChatAgents(p.refresh === true), p.refresh === true));
  handle(HARNESS_METHODS.chatAgentSetLaunch, async (p) => {
    if (!isChatAgentId(p.agent)) throw new Error(`Unknown agent ${String(p.agent)}`);
    await updateChatAgentLaunch(p.agent, {
      command: p.command,
      env: p.env,
      codexConnection: p.codexConnection,
      ...(p.agent === "codex" && p.appServerCommand !== undefined ? { appServerCommand: p.appServerCommand } : {}),
      ...(p.agent === "claude" && p.claudeChrome !== undefined ? { claudeChrome: p.claudeChrome } : {}),
      ...(supportsDefaultModel(p.agent) && p.defaultModel !== undefined ? { defaultModel: p.defaultModel } : {}),
    });
    const agents = await withAgentModelCatalogs(await listChatAgents(false), false);
    // What another window shows of the agent changed; an environment value it never sees did not.
    if ([p.command, p.appServerCommand, p.codexConnection, p.claudeChrome, p.defaultModel].some((v) => v !== undefined)) broadcast(CHAT_AGENT_NOTIFICATIONS.chatAgentsChanged, agents);
    return agents;
  });
}

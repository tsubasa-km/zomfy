// The Master's conversation on the real chats layer (handlers/master-handlers.ts): a fresh start lets
// go of Claude's process first, and an adopted chat moves into the Master's home
// (docs/specs/master/overview.md#one-conversation).

import { afterEach, describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import type * as acp from "@agentclientprotocol/sdk";
import type { query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Master, MoveSessionParams } from "@zomfy/protocol";
import { masterChats } from "./handlers/master-handlers.ts";
import type { HandlerContext } from "./handlers/handler-context.ts";
import { runClaudeTurn } from "./claude-turn.ts";
import { useQueryForTests } from "./claude-query.ts";

/** A Claude process kept up after its turn, as background tasks or a wake-up keep it. */
class KeptClaude {
  sent = 0;
  inputClosed = false;
  private queue: SDKMessage[] = [];
  private wake: (() => void) | null = null;
  private ended = false;

  readonly query = ((params: Parameters<typeof query>[0]) => {
    const prompt = params.prompt as AsyncIterable<SDKUserMessage>;
    params.options?.abortController?.signal.addEventListener("abort", () => this.end());
    void (async () => {
      for await (const _ of prompt) this.sent++;
      this.inputClosed = true;
      this.end();
    })();
    const self = this;
    async function* messages(): AsyncGenerator<SDKMessage> {
      for (;;) {
        while (self.queue.length > 0) yield self.queue.shift()!;
        if (self.ended) return;
        await new Promise<void>((resolve) => (self.wake = resolve));
      }
    }
    return Object.assign(messages(), { setPermissionMode: async () => undefined, getContextUsage: async () => ({}) });
  }) as unknown as typeof query;

  emit(...messages: SDKMessage[]): void {
    this.queue.push(...messages);
    this.wake?.();
  }

  private end(): void {
    this.ended = true;
    this.wake?.();
  }
}

const sdk = (message: Record<string, unknown>): SDKMessage => message as unknown as SDKMessage;
const until = async (condition: () => boolean, ms = 2000): Promise<void> => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

interface Record_ {
  id: string;
  folderId: string;
  claudeSessionId: string | null;
  promptSuggestion: string | null;
  [key: string]: unknown;
}

function chatsLayer(record: Record_, extra: Partial<HandlerContext> = {}) {
  const records = new Map([[record.id, record]]);
  const pendingTurns = new Map<string, AbortController>();
  const notices: string[] = [];
  const moves: MoveSessionParams[] = [];
  const ctx = {
    sessions: {
      get: (id: string) => records.get(id),
      update: (id: string, patch: Partial<Record_>) => records.set(id, { ...records.get(id)!, ...patch }),
      list: () => [...records.values()],
    },
    folders: {},
    pendingTurns,
    runTurn: async () => "end_turn",
    acpAgents: { release: () => undefined },
    autoResume: { disable: () => undefined },
    emit: async (_id: string, update: acp.SessionUpdate) => void notices.push((update as { title?: string }).title ?? update.sessionUpdate),
    moveSession: async (params: MoveSessionParams) => {
      moves.push(params);
      records.set(params.sessionId, { ...records.get(params.sessionId)!, folderId: params.folderId! });
      return {} as never;
    },
    ...extra,
  } as unknown as HandlerContext;
  return { chats: masterChats(ctx), records, pendingTurns, notices, moves };
}

const master = { homeFolderId: "master-home" } as Master;

describe("a fresh start of the conversation", () => {
  afterEach(() => useQueryForTests(null));

  /** A finished turn whose process stays up for a background task, as a wake-up would keep it. */
  async function keptProcess(sessionId: string, woken: string[], onTasks: (tasks: string[]) => void = () => undefined) {
    const claude = new KeptClaude();
    useQueryForTests(claude.query);
    const done = runClaudeTurn({
      acpSessionId: sessionId,
      state: { cwd: tmpdir(), claudeSessionId: null, options: { permissionMode: "default" } as never },
      prompt: [{ type: "text", text: "start the build" }],
      messageId: crypto.randomUUID(),
      abort: new AbortController(),
      emit: async () => undefined,
      askPermission: async () => ({ outcome: { outcome: "cancelled" } }),
      onWake: (notification) => woken.push(notification),
      onBackgroundTasks: onTasks,
    });
    await until(() => claude.sent === 1);
    claude.emit(
      sdk({ type: "system", subtype: "init", session_id: "claude-old", slash_commands: [], permissionMode: "default" }),
      sdk({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "t0", task_type: "local_bash", description: "Build" }] }),
      sdk({ type: "result", subtype: "success", result: "building", is_error: false, usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0, modelUsage: {} }),
    );
    await done;
    expect(claude.inputClosed).toBe(false);
    return claude;
  }

  test("lets go of the process Claude kept up, so nothing of the old context wakes the chat or writes back", async () => {
    const sessionId = `fresh-${crypto.randomUUID()}`;
    const woken: string[] = [];
    const claude = await keptProcess(sessionId, woken);
    const { chats, records, notices } = chatsLayer({ id: sessionId, folderId: "master-home", claudeSessionId: "claude-old", promptSuggestion: "old idea" });
    await chats.fresh(sessionId);
    expect(claude.inputClosed).toBe(true);
    expect(records.get(sessionId)).toMatchObject({ claudeSessionId: null, promptSuggestion: null });
    expect(notices.at(-1)).toBe("Fresh start");
    // The task the old process ran finishing now would have woken the chat in the old context.
    claude.emit(
      sdk({ type: "system", subtype: "task_notification", task_id: "t0", status: "completed", output_file: "/tmp/t0", summary: "Build done" }),
      sdk({ type: "prompt_suggestion", suggestion: "from the old context" }),
    );
    await Bun.sleep(30);
    expect(woken).toEqual([]);
    expect(records.get(sessionId)).toMatchObject({ claudeSessionId: null, promptSuggestion: null });
  });

  test("a turn that starts while the process is let go keeps the context", async () => {
    const sessionId = `fresh-${crypto.randomUUID()}`;
    let layer: ReturnType<typeof chatsLayer> | null = null;
    // The process lets its tasks go during the release: a turn starts in that moment.
    await keptProcess(sessionId, [], (tasks) => {
      if (tasks.length === 0) layer?.pendingTurns.set(sessionId, new AbortController());
    });
    layer = chatsLayer({ id: sessionId, folderId: "master-home", claudeSessionId: "claude-old", promptSuggestion: null });
    await expect(layer.chats.fresh(sessionId)).rejects.toThrow(/turn to end/);
    expect(layer.records.get(sessionId)!.claudeSessionId).toBe("claude-old");
    expect(layer.notices).not.toContain("Fresh start");
  });
});

describe("an adopted conversation moves into the Master's home", () => {
  test("with the chats' own move, after the turn that runs there", async () => {
    const { chats, records, pendingTurns, moves } = chatsLayer({ id: "s-bot", folderId: "bot-home", claudeSessionId: "c", promptSuggestion: null });
    expect(chats.inHome("s-bot", master)).toBe(false);
    pendingTurns.set("s-bot", new AbortController());
    const moving = chats.moveHome("s-bot", master);
    await Bun.sleep(30);
    expect(moves).toEqual([]);
    pendingTurns.delete("s-bot");
    await moving;
    expect(moves).toEqual([{ sessionId: "s-bot", folderId: "master-home" }]);
    expect(records.get("s-bot")!.folderId).toBe("master-home");
    expect(chats.inHome("s-bot", master)).toBe(true);
  });
});

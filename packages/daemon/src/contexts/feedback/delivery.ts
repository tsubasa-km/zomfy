// Sends a feedback bundle's summary to the chat that asked for the feedback, in the person's own
// Zomfy (docs/specs/dev-feedback-overlay.md, "Delivery to the chat that asked"). That chat may live on
// another daemon than this one (a preview's daemon reports to the person's), so it speaks the target
// daemon's JSON-RPC over its WebSocket, one message per text frame, as a window does, but never
// answers the daemon's requests (approvals stay with the person's windows) and stays connected only
// for a moment at a time.
import { readFile } from "node:fs/promises";
import { HARNESS_METHODS, PROMPT_NOT_SENT_META, type FeedbackDelivery } from "@zomfy/protocol";

export interface FeedbackTarget {
  sessionId: string;
  /** The real daemon's connection file (`daemon.json`): url, token, protocolPrefix. */
  daemonFile: string;
}

export interface DeliveryOptions {
  pollMs?: number;
  maxWaitMs?: number;
  /** How long to wait for the daemon to echo the prompt before leaving. */
  echoMs?: number;
  connectMs?: number;
  log?: (line: string) => void;
}

interface SessionRow {
  id: string;
  title?: string;
  status?: string;
}

const ACP_PROTOCOL_VERSION = 1;

/**
 * The chat to report to: the one the window names (a dev build started by an agent knows its
 * chat), else the one this daemon was started for (a preview: `ZOMFY_FEEDBACK_REPORT_TO`), on the
 * daemon `ZOMFY_FEEDBACK_DAEMON` names (the person's, for a preview) or this one. Null when none.
 */
export function feedbackTarget(reportTo: string | undefined, ownDaemonFile: string, env: Record<string, string | undefined> = process.env): FeedbackTarget | null {
  const sessionId = reportTo || env.ZOMFY_FEEDBACK_REPORT_TO;
  if (!sessionId) return null;
  return { sessionId, daemonFile: env.ZOMFY_FEEDBACK_DAEMON || ownDaemonFile };
}

/** The prompt the agent gets: the summary, said to come from the person's marks in the preview. */
export function feedbackPrompt(summary: string): string {
  return `The person marked up the preview and sent this feedback:\n\n${summary}`;
}

interface Rpc {
  request(method: string, params: unknown): Promise<unknown>;
  /** Resolves on the first notification for which `match` is true. */
  notified(match: (method: string, params: unknown) => boolean): Promise<void>;
  close(): void;
}

async function connect(target: FeedbackTarget, timeoutMs: number): Promise<Rpc> {
  const info = JSON.parse(await readFile(target.daemonFile, "utf8")) as { url?: string; token?: string; protocolPrefix?: string };
  if (!info.url || !info.token) throw new Error(`${target.daemonFile} names no daemon`);
  const socket = new WebSocket(info.url, [`${info.protocolPrefix ?? "zomfy.token."}${info.token}`]);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no answer from ${info.url}`)), timeoutMs);
    socket.addEventListener("open", () => (clearTimeout(timer), resolve()), { once: true });
    socket.addEventListener("error", () => (clearTimeout(timer), reject(new Error(`cannot reach ${info.url}`))), { once: true });
  });
  let next = 1;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const watchers = new Set<{ match: (method: string, params: unknown) => boolean; resolve: () => void }>();
  socket.addEventListener("message", (event) => {
    let message: { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { message?: string } };
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (message.method) {
      // A request from the daemon (an approval) is left to the person's windows.
      if (message.id !== undefined) return;
      for (const watcher of [...watchers]) {
        if (watcher.match(message.method, message.params)) {
          watchers.delete(watcher);
          watcher.resolve();
        }
      }
      return;
    }
    const waiting = typeof message.id === "number" ? pending.get(message.id) : undefined;
    if (!waiting) return;
    pending.delete(message.id as number);
    if (message.error) waiting.reject(new Error(message.error.message ?? "the daemon refused"));
    else waiting.resolve(message.result);
  });
  socket.addEventListener("close", () => {
    for (const waiting of pending.values()) waiting.reject(new Error("the daemon closed the connection"));
    pending.clear();
  });
  const rpc: Rpc = {
    request(method, params) {
      const id = next++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      });
    },
    notified(match) {
      return new Promise((resolve) => watchers.add({ match, resolve }));
    },
    close() {
      socket.close();
    },
  };
  await rpc.request("initialize", { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "zomfy-feedback", version: "0" } });
  return rpc;
}

async function findSession(rpc: Rpc, sessionId: string): Promise<SessionRow | null> {
  const list = (await rpc.request(HARNESS_METHODS.sessionsList, {})) as SessionRow[];
  return (Array.isArray(list) ? list : []).find((s) => s.id === sessionId) ?? null;
}

/** A prompt now would stop the turn that runs, or one waiting on the person. */
function busy(session: SessionRow): boolean {
  return session.status === "working" || session.status === "needs-you";
}

const timeout = (ms: number) => new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms));

/** Sends the prompt, then leaves once the daemon shows it (or a moment later): the turn runs on without us. */
async function prompt(rpc: Rpc, sessionId: string, text: string, echoMs: number): Promise<void> {
  const echoed = rpc.notified((method, params) => method === "session/update" && (params as { sessionId?: string } | null)?.sessionId === sessionId);
  const reply = rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] }).then(
    (result) => ({ result: result as { _meta?: Record<string, unknown> } | null }),
    (error: Error) => ({ error }),
  );
  const first = await Promise.race([echoed.then(() => "echoed" as const), reply, timeout(echoMs)]);
  if (typeof first === "object" && "error" in first) throw first.error;
  const meta = typeof first === "object" ? first.result?._meta : undefined;
  if (meta?.[PROMPT_NOT_SENT_META] === true) {
    throw new Error("the chat did not take the prompt");
  }
}

// One waiting delivery at a time per chat, in the order sent: two waiting at once could both see the
// chat idle, and the second would stop the turn the first started.
const queues = new Map<string, Promise<void>>();

export async function deliverFeedback(summary: string, target: FeedbackTarget | null, options: DeliveryOptions = {}): Promise<FeedbackDelivery> {
  const { pollMs = 3000, maxWaitMs = 30 * 60_000, echoMs = 3000, connectMs = 3000, log = () => {} } = options;
  if (!target) return { kind: "clipboard", reason: "No chat to report to." };
  const text = feedbackPrompt(summary);
  let session: SessionRow | null;
  let rpc: Rpc | null = null;
  try {
    rpc = await connect(target, connectMs);
    session = await findSession(rpc, target.sessionId);
    if (!session) return { kind: "clipboard", reason: `Zomfy has no chat ${target.sessionId}.` };
    const title = session.title ?? target.sessionId;
    if (!busy(session) && !queues.has(target.sessionId)) {
      await prompt(rpc, target.sessionId, text, echoMs);
      return { kind: "sent", title };
    }
  } catch (error) {
    return { kind: "clipboard", reason: error instanceof Error ? error.message : String(error) };
  } finally {
    rpc?.close();
  }

  // Busy: checked again every few seconds, a short connection each time, until it is idle.
  const title = session.title ?? target.sessionId;
  const before = queues.get(target.sessionId) ?? Promise.resolve();
  const waiting = before.then(async () => {
    const until = Date.now() + maxWaitMs;
    for (;;) {
      await timeout(pollMs);
      let conn: Rpc | null = null;
      try {
        conn = await connect(target, connectMs);
        const now = await findSession(conn, target.sessionId);
        if (!now) return log(`feedback for ${title} dropped: the chat is gone`);
        if (!busy(now)) {
          await prompt(conn, target.sessionId, text, echoMs);
          return log(`feedback sent to ${title}`);
        }
      } catch (error) {
        log(`feedback for ${title}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        conn?.close();
      }
      if (Date.now() >= until) return log(`feedback for ${title} not sent: the chat stayed busy`);
    }
  });
  const settled = waiting.finally(() => {
    if (queues.get(target.sessionId) === settled) queues.delete(target.sessionId);
  });
  queues.set(target.sessionId, settled);
  return { kind: "queued", title };
}

/**
 * The chat's own id, for what its agent runs: a preview or dev build it starts reports the person's
 * UI feedback back to this chat (docs/specs/dev-feedback-overlay.md).
 */
export function chatIdEnv(sessionId: string): Record<string, string> {
  return { ZOMFY_SESSION_ID: sessionId };
}

import { afterEach, expect, test } from "bun:test";
import * as acp from "@agentclientprotocol/sdk";
import { AcpServer } from "@agentclientprotocol/sdk/experimental/server";
import { MANAGER_METHODS, MANAGER_ROUTING_CAPABILITY, type ManagerCallParams, type ManagerCallResult } from "@zomfy/protocol";
import { ConnectionClients } from "./connection-clients.ts";
import { ManagerRouting } from "./manager-routing.ts";

// Windows reach the daemon through the SDK's AcpServer (websocket-server.ts), which answers a link's
// `initialize` before it runs the app's onConnect handlers. The daemon is wired here as harness-agent.ts
// wires it, so a window's identity, its capability and its close are tracked in that real order.

const NOTE_TURN = "_test/noteTurn";

function daemon({ reportCloses = true } = {}) {
  const connectionClients = new ConnectionClients();
  const routing = new ManagerRouting();
  const app = acp
    .agent({ name: "daemon" })
    .onConnect((connection) => {
      const client = connectionClients.add(connection.client);
      void connection.closed.finally(() => {
        if (!reportCloses) return;
        connectionClients.delete(client);
        routing.forgetClient(client);
      });
    })
    .onRequest("initialize", (ctx) => {
      routing.noteInitialize(connectionClients.canonical(ctx.client), ctx.params);
      return { protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {} };
    })
    // Stands in for session/prompt: the window that sends it started the caller's turn.
    .onRequest(NOTE_TURN, (raw: unknown) => raw as { sessionId: string }, (ctx) => {
      routing.noteTurn(ctx.params.sessionId, connectionClients.canonical(ctx.client));
      return {};
    });
  return { server: new AcpServer({ agent: app }), routing };
}

const opened: Array<() => void> = [];
afterEach(() => {
  for (const close of opened.splice(0)) close();
});

/** A window's WebSocket link to the server, in memory: what Bun's socket would carry, as text frames. */
async function openWindow(server: AcpServer, name: string, carriesManagerCalls = true) {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const emit = (type: string, event: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener(event);
  };
  let toWindow!: ReadableStreamDefaultController<acp.AnyMessage>;
  let open = true;
  const socket = {
    get readyState() {
      return open ? 1 : 3;
    },
    send(data: string) {
      if (open) toWindow.enqueue(JSON.parse(data));
    },
    close() {
      if (!open) return;
      open = false;
      toWindow.close();
      emit("close", { code: 1000, reason: "" });
    },
    addEventListener(type: string, listener: (event: unknown) => void) {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      listeners.get(type)?.delete(listener);
    },
  };
  server.prepareWebSocketUpgrade().accept(socket);
  const stream: acp.Stream = {
    readable: new ReadableStream({ start: (controller) => void (toWindow = controller) }),
    writable: new WritableStream({ write: (message) => emit("message", { data: JSON.stringify(message) }) }),
  };
  const calls: ManagerCallParams[] = [];
  const connection = acp
    .client({ name })
    .onRequest(MANAGER_METHODS.managerCall, (raw: unknown) => raw as ManagerCallParams, (ctx): ManagerCallResult => {
      calls.push(ctx.params);
      return { result: name };
    })
    .connect(stream);
  await connection.agent.request(acp.methods.agent.initialize, {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: carriesManagerCalls ? { _meta: { [MANAGER_ROUTING_CAPABILITY]: true } } : {},
  });
  // The server runs onConnect right after it answers initialize.
  await Bun.sleep(5);
  const close = async () => {
    socket.close();
    await connection.closed.catch(() => undefined);
    await Bun.sleep(5);
  };
  opened.push(() => socket.close());
  return {
    calls,
    close,
    startTurn: (sessionId: string) => connection.agent.request(NOTE_TURN, { sessionId }),
  };
}

test("a newer window closing leaves the calls to the window still open", async () => {
  // The person opened a pop-out (or the dashboard) after the main window, then closed it.
  const { server, routing } = daemon();
  await openWindow(server, "main");
  const popOut = await openWindow(server, "pop-out");
  await popOut.close();

  expect(await routing.route("chat", "list_sessions", {})).toEqual({ result: "main" });
});

test("the window that started the caller's turn carries its calls", async () => {
  const { server, routing } = daemon();
  const main = await openWindow(server, "main");
  await openWindow(server, "pop-out");
  await main.startTurn("chat");

  expect(await routing.route("chat", "list_sessions", {})).toEqual({ result: "main" });
  // Another chat's calls still go to the newest window.
  expect(await routing.route("other", "list_sessions", {})).toEqual({ result: "pop-out" });
});

test("when the turn's window has closed, the next open window carries the call", async () => {
  const { server, routing } = daemon();
  await openWindow(server, "main");
  const popOut = await openWindow(server, "pop-out");
  await popOut.startTurn("chat");
  await popOut.close();

  expect(await routing.route("chat", "list_sessions", {})).toEqual({ result: "main" });
});

test("a link known to be closed is never used, even before its close is reported", async () => {
  // As when a link closes while the server answers its initialize: onConnect never runs for it.
  const { server, routing } = daemon({ reportCloses: false });
  await openWindow(server, "main");
  const popOut = await openWindow(server, "pop-out");
  await popOut.close();

  expect(await routing.route("chat", "list_sessions", {})).toEqual({ result: "main" });
});

test("a window that does not carry manager calls is never asked", async () => {
  const { server, routing } = daemon();
  await openWindow(server, "main");
  const other = await openWindow(server, "other client", false);
  await other.startTurn("chat");

  expect(await routing.route("chat", "list_sessions", {})).toEqual({ result: "main" });
});

test("with every window closed the call says so instead of failing on a closed link", async () => {
  const { server, routing } = daemon();
  const main = await openWindow(server, "main");
  await main.close();

  const done = await routing.route("chat", "list_sessions", {});
  expect(done.isError).toBe(true);
  expect(String(done.result)).toContain("No Zomfy window is open");
});

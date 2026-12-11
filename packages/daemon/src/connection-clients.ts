import type * as acp from "@agentclientprotocol/sdk";

// The ACP SDK hands each request handler a fresh `ctx.client` object, so it never equals the
// `connection.client` seen when the window connected. Anything keyed by the window (whether it
// closed, whether it runs manager calls) has to go through one client per connection. All of a
// connection's clients share its context (`cx`), which is what this keys on.
//
// Which client comes first depends on the transport: `app.connect` runs onConnect before the first
// request, but the SDK's AcpServer (websocket-server.ts, every window) answers `initialize` before
// it runs onConnect. So the first client seen for a connection, from either side, becomes its client.

type Keyed = { readonly cx?: { readonly signal?: AbortSignal } };

function connectionKey(client: acp.AgentContext): object {
  return (client as unknown as Keyed).cx ?? client;
}

/** False once the client's connection has closed: a request sent through it can no longer arrive. */
export function linkOpen(client: acp.AgentContext): boolean {
  return (client as unknown as Keyed).cx?.signal?.aborted !== true;
}

export class ConnectionClients {
  private readonly byConnection = new WeakMap<object, acp.AgentContext>();

  /** Called when a window connects; returns the client to key that window by from now on. */
  add(client: acp.AgentContext): acp.AgentContext {
    return this.canonical(client);
  }

  delete(client: acp.AgentContext): void {
    this.byConnection.delete(connectionKey(client));
  }

  /** The connection's one client for any client of that connection (a request's `ctx.client`). */
  canonical(client: acp.AgentContext): acp.AgentContext {
    const key = connectionKey(client);
    const known = this.byConnection.get(key);
    if (known) return known;
    this.byConnection.set(key, client);
    return client;
  }
}

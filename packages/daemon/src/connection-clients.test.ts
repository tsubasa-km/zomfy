import { expect, test } from "bun:test";
import type * as acp from "@agentclientprotocol/sdk";
import { ConnectionClients, linkOpen } from "./connection-clients.ts";

// A request's ctx.client is a new object each time; it must still count as its window's client,
// or an ask to that window looks like one to a closed window and is sent again.

const clientOf = (cx: object) => ({ cx }) as unknown as acp.AgentContext;

test("a request's client maps to the client its connection made", () => {
  const clients = new ConnectionClients();
  const cx = {};
  const connected = clientOf(cx);
  clients.add(connected);
  expect(clients.canonical(clientOf(cx))).toBe(connected);
  expect(clients.canonical(clientOf(cx))).toBe(connected);
});

test("a request handled before the window's onConnect maps to the same client as onConnect's", () => {
  // AcpServer answers `initialize` before it runs onConnect: the first client seen wins either way.
  const clients = new ConnectionClients();
  const cx = {};
  const initializing = clientOf(cx);
  expect(clients.canonical(initializing)).toBe(initializing);
  expect(clients.add(clientOf(cx))).toBe(initializing);
  expect(clients.canonical(clientOf(cx))).toBe(initializing);
});

test("a client's link counts as open until its connection's signal aborts", () => {
  const closing = new AbortController();
  const client = { cx: { signal: closing.signal } } as unknown as acp.AgentContext;
  expect(linkOpen(client)).toBe(true);
  closing.abort();
  expect(linkOpen(client)).toBe(false);
});

test("other connections, and closed ones, keep their own client", () => {
  const clients = new ConnectionClients();
  const a = clientOf({});
  const cx = {};
  const b = clientOf(cx);
  clients.add(a);
  clients.add(b);
  const other = clientOf({});
  expect(clients.canonical(other)).toBe(other);
  clients.delete(b);
  const late = clientOf(cx);
  expect(clients.canonical(late)).toBe(late);
});

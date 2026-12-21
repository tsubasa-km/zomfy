import { describe, expect, test } from "bun:test";
import type * as acp from "@agentclientprotocol/sdk";
import { CHAT_META, toBase64Url, type PushKind, type SessionInfo } from "@zomfy/protocol";
import { relayDeviceId } from "@zomfy/relay-contract";
import type { DevicePush, DeviceRecord } from "./device-store.ts";
import { PhoneRelay } from "./phone-relay.ts";
import { PushNotifier, type OutgoingPush } from "./push-notifier.ts";
import { askEvent, pushBody, PushLimiter, sessionEvents, wants } from "./push-rules.ts";

// docs/specs/mobile/push.md, acceptance: each rule fires once per event; two events in 10 s give one
// push; no push for the chat open on the device; the body never carries the prompt.

const MARKER = "PROMPT-MARKER-5f1c";
const TOKEN = "ExponentPushToken[abcdefgh12345678]";

const chat = (id: string, extra: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  projectId: "p1",
  agent: "claude",
  options: { model: null, permissionMode: "default", effort: null },
  folderId: "f1",
  cwd: "/",
  title: id,
  status: "idle",
  createdAt: 0,
  turnStartedAt: null,
  ...extra,
});

const ask = (sessionId: string, toolName = "Bash"): acp.RequestPermissionRequest => ({
  sessionId,
  toolCall: { toolCallId: "t1", title: `Run ${MARKER}`, rawInput: { command: `echo ${MARKER}` }, _meta: { [CHAT_META.toolName]: toolName } },
  options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
});

const device = (id: string, kinds: PushKind[] = ["finished", "failed"]): { id: string; push: DevicePush } => ({ id, push: { token: TOKEN, kinds } });

function notifier(options: { devices?: { id: string; push?: DevicePush }[]; sessions?: SessionInfo[]; onScreen?: string | null; linked?: boolean } = {}) {
  const sent: { deviceId: string; push: OutgoingPush }[] = [];
  let now = 1_000_000;
  const sessions = new Map((options.sessions ?? []).map((s) => [s.id, s]));
  const n = new PushNotifier({
    hostId: () => "host-1",
    devices: () => options.devices ?? [device("d1")],
    onScreen: () => options.onScreen ?? null,
    session: (id) => sessions.get(id),
    send: (deviceId, push) => {
      if (options.linked === false) return false;
      sent.push({ deviceId, push });
      return true;
    },
    now: () => now,
  });
  return { n, sent, tick: (ms: number) => (now += ms), sessions };
}

describe("push rules", () => {
  test("a turn that finishes or fails, and a usage limit, each push once; helpers and workflow steps do not", () => {
    expect(sessionEvents(chat("a", { status: "working" }), chat("a")).map((e) => e.kind)).toEqual(["finished"]);
    expect(sessionEvents(chat("a", { status: "working" }), chat("a", { status: "error" })).map((e) => e.kind)).toEqual(["failed"]);
    expect(sessionEvents(chat("a", { status: "error" }), chat("a", { status: "error" }))).toEqual([]);
    expect(sessionEvents(chat("a"), chat("a", { autoResume: { fireAt: Date.UTC(2026, 0, 1, 14, 0), resetKnown: true, attempt: 0 } })).map((e) => e.kind)).toEqual([
      "usage-limit",
    ]);
    expect(sessionEvents(chat("h", { status: "working", parentId: "a" }), chat("h", { parentId: "a" }))).toEqual([]);
    expect(sessionEvents(chat("w", { status: "working", origin: "workflow" }), chat("w", { origin: "workflow" }))).toEqual([]);
    expect(sessionEvents(undefined, chat("new"))).toEqual([]);
  });

  test("an ask is a question, an approval or the Master's; a helper's names the thread it works for", () => {
    expect(askEvent(ask("a", "AskUserQuestion"), chat("a"), undefined)?.kind).toBe("question");
    expect(askEvent(ask("a"), chat("a"), undefined)?.kind).toBe("approval");
    expect(askEvent(ask("b"), chat("b", { origin: "master" }), undefined)?.kind).toBe("master");
    expect(askEvent(ask("h"), chat("h", { parentId: "lead" }), chat("lead", { title: "Lead" }))).toEqual({ kind: "approval", sessionId: "h", title: "Lead" });
    expect(askEvent(ask("w"), chat("w", { origin: "workflow" }), undefined)).toBeNull();
  });

  test("approvals and questions always go; the rest only when picked; never about the chat on screen", () => {
    const event = { kind: "finished" as const, sessionId: "a", title: "A" };
    expect(wants(device("d", []), { ...event, kind: "approval" }, null)).toBe(true);
    expect(wants(device("d", []), event, null)).toBe(false);
    expect(wants(device("d", ["finished"]), event, null)).toBe(true);
    expect(wants(device("d", ["finished"]), event, "a")).toBe(false);
    expect(wants({ id: "d" }, { ...event, kind: "approval" }, null)).toBe(false);
  });

  test("one push per chat per 10 s and 60 an hour per device", () => {
    const limiter = new PushLimiter();
    expect(limiter.allow("d", "a", 0)).toBe(true);
    expect(limiter.allow("d", "a", 5_000)).toBe(false);
    expect(limiter.allow("d", "b", 5_000)).toBe(true);
    expect(limiter.allow("d", "a", 10_000)).toBe(true);
    let at = 20_000;
    for (let i = 0; i < 57; i++) limiter.allow("d", `c${i}`, (at += 1));
    expect(limiter.allow("d", "x", (at += 1))).toBe(false);
    expect(limiter.allow("d", "x", 3_700_000)).toBe(true);
    expect(limiter.dropped).toBe(2);
  });

  test("bodies are the fixed set", () => {
    expect(pushBody({ kind: "approval" })).toBe("Needs approval");
    expect(pushBody({ kind: "question" })).toBe("Has a question");
    expect(pushBody({ kind: "usage-limit", resumesAt: new Date(2026, 0, 1, 14, 5).getTime() })).toBe("Paused until 14:05");
  });
});

describe("the push notifier", () => {
  test("an ask pushes once, with the chat's name and a fixed body, never the prompt or tool input", () => {
    const { n, sent } = notifier({ sessions: [chat("a", { title: "Fix the build" })] });
    n.asked("ask-1", ask("a"));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      deviceId: "d1",
      push: {
        token: TOKEN,
        title: "Fix the build",
        body: "Needs approval",
        data: { hostId: "host-1", sessionId: "a", kind: "approval" },
        tag: "host-1/a",
        channel: "approvals",
      },
    });
    expect(JSON.stringify(sent)).not.toContain(MARKER);
  });

  test("two events of a chat in 10 s give one push; a chat's change pushes once per event", () => {
    const { n, sent, tick } = notifier();
    n.sessionsChanged([chat("a", { status: "working" })]);
    n.sessionsChanged([chat("a")]);
    n.sessionsChanged([chat("a")]);
    expect(sent.map((s) => s.push.body)).toEqual(["Finished"]);
    n.sessionsChanged([chat("a", { status: "working" })]);
    tick(5_000);
    n.sessionsChanged([chat("a", { status: "error" })]);
    expect(sent).toHaveLength(1);
    expect(n.dropped).toBe(1);
  });

  test("no push about the chat the phone shows; none leaves without a relay link", () => {
    const shown = notifier({ onScreen: "a", sessions: [chat("a")] });
    shown.n.asked("ask-1", ask("a"));
    expect(shown.sent).toEqual([]);
    const unlinked = notifier({ linked: false, sessions: [chat("a")] });
    unlinked.n.asked("ask-1", ask("a"));
    expect(unlinked.n.notSent).toBe(1);
  });
});

describe("pushes on the relay link", () => {
  const record: DeviceRecord = {
    id: "0b6f7a52-3d0c-4a43-9a57-4f6f1b1c2d3e",
    name: "Pixel",
    model: null,
    publicKey: toBase64Url(new Uint8Array(32).fill(1)),
    boxPublicKey: toBase64Url(new Uint8Array(32).fill(2)),
    scopes: ["chats:read"],
    createdAt: 0,
    lastSeenAt: null,
    push: { token: TOKEN, kinds: [] },
  };

  function relay() {
    const pushes: (DevicePush | null)[] = [];
    const sent: object[] = [];
    const phoneRelay = new PhoneRelay({
      gateway: { attachRelay: () => null, pairDevice: async () => ({}) as never, notifyChanged: () => {} } as never,
      store: { list: () => [record], get: () => record, loaded: true, hostBoxSecretKey: () => null, setPush: async (_id: string, push: DevicePush | null) => (pushes.push(push), true) } as never,
      relayConfig: () => null,
    });
    return { phoneRelay, pushes, sent, port: { send: (m: object) => (sent.push(m), true) } };
  }

  test("a push goes on the link for the device's relay id, only while the link is up", () => {
    const { phoneRelay, sent, port } = relay();
    const push: OutgoingPush = { token: TOKEN, title: "A", body: "Finished", data: { hostId: "h", sessionId: "a", kind: "finished" }, tag: "h/a", channel: "activity" };
    expect(phoneRelay.sendPush(record.id, push)).toBe(false);
    phoneRelay.online(port);
    expect(phoneRelay.sendPush(record.id, push)).toBe(true);
    expect(sent.at(-1)).toEqual({ ch: "phone", type: "push", deviceId: relayDeviceId(record.id), ...push });
  });

  test("DeviceNotRegistered drops the device's token; another error keeps it", () => {
    const { phoneRelay, pushes } = relay();
    phoneRelay.message({ ch: "phone", type: "push-result", deviceId: relayDeviceId(record.id), error: "MessageRateExceeded" });
    expect(pushes).toEqual([]);
    phoneRelay.message({ ch: "phone", type: "push-result", deviceId: relayDeviceId(record.id), error: "DeviceNotRegistered" });
    expect(pushes).toEqual([null]);
  });
});

// Sends pushes to paired phones (docs/specs/mobile/push.md): it hears every ask and every change of
// the chats, decides with push-rules.ts who gets what, and hands each push to the phone relay, which
// sends it on the host link for Zomfy Relay to post to Expo. Without a relay link nothing is sent
// (a phone on the LAN gets its asks while its app is open), and that is logged once per kind of loss.

import type * as acp from "@agentclientprotocol/sdk";
import type { PushData, SessionInfo } from "@zomfy/protocol";
import type { AskObserver } from "./ask-every-client.ts";
import { askEvent, pushBody, pushChannel, PushLimiter, sessionEvents, wants, type PushDevice, type PushEvent } from "./push-rules.ts";

export interface OutgoingPush {
  token: string;
  title: string;
  body: string;
  data: PushData;
  tag: string;
  channel: "approvals" | "activity";
}

export interface PushNotifierDeps {
  /** This host's id, as phones paired it (PairedHost.hostId). */
  hostId: () => string;
  devices: () => readonly PushDevice[];
  /** The chat a device shows now, as it reported it. */
  onScreen: (deviceId: string) => string | null;
  session: (id: string) => SessionInfo | undefined;
  /** Sends a push to a device; false when it could not leave (no relay link). */
  send: (deviceId: string, push: OutgoingPush) => boolean;
  now?: () => number;
  log?: (message: string) => void;
}

export class PushNotifier implements AskObserver {
  private readonly limiter = new PushLimiter();
  private known = new Map<string, SessionInfo>();
  private unsent = 0;

  constructor(private readonly deps: PushNotifierDeps) {}

  asked(_askId: string, request: acp.RequestPermissionRequest): void {
    const session = this.deps.session(request.sessionId);
    const parent = session?.parentId ? this.deps.session(session.parentId) : undefined;
    const event = askEvent(request, session, parent);
    if (event) this.notify(event);
  }

  settled(): void {
    // An answered ask needs no push; the phone's card closes on _harness/permissions/resolved.
  }

  /** The whole chat list after a change: pushes for what changed since the last list. */
  sessionsChanged(sessions: readonly SessionInfo[]): void {
    const before = this.known;
    this.known = new Map(sessions.map((s) => [s.id, s]));
    for (const session of sessions) for (const event of sessionEvents(before.get(session.id), session)) this.notify(event);
  }

  /** Pushes that did not leave because no relay link was up, for the log and tests. */
  get notSent(): number {
    return this.unsent;
  }

  get dropped(): number {
    return this.limiter.dropped;
  }

  private notify(event: PushEvent): void {
    const now = this.deps.now?.() ?? Date.now();
    const hostId = this.deps.hostId();
    for (const device of this.deps.devices()) {
      if (!wants(device, event, this.deps.onScreen(device.id)) || !device.push) continue;
      if (!this.limiter.allow(device.id, event.sessionId, now)) {
        this.deps.log?.(`push: dropped a ${event.kind} push over the rate limit (${this.limiter.dropped} so far)`);
        continue;
      }
      const sent = this.deps.send(device.id, {
        token: device.push.token,
        title: event.title.slice(0, 120),
        body: pushBody(event),
        data: { hostId, sessionId: event.sessionId, kind: event.kind },
        tag: `${hostId}/${event.sessionId}`,
        channel: pushChannel(event.kind)
      });
      if (!sent && this.unsent++ === 0) this.deps.log?.("push: not sent, this host has no Zomfy Relay link up");
    }
  }
}

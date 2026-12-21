// When the daemon notifies a paired phone, and what the notification says (docs/specs/mobile/push.md).
// Pure: the events a chat's changes and asks make, who gets each, and the rate limits. A push says
// only the chat's name and one of a fixed set of bodies; prompt text, tool input and file names never
// leave the daemon in one.

import type * as acp from "@agentclientprotocol/sdk";
import { ALWAYS_PUSHED, CHAT_META, type PushKind, type SessionInfo } from "@zomfy/protocol";

export interface PushEvent {
  kind: PushKind;
  /** The chat the push opens. */
  sessionId: string;
  /** The chat's name. */
  title: string;
  /** A usage-limit pause: when the chat resumes. */
  resumesAt?: number;
}

/** The fixed bodies; a usage limit names when it lifts. */
export function pushBody(event: Pick<PushEvent, "kind" | "resumesAt">): string {
  switch (event.kind) {
    case "approval":
      return "Needs approval";
    case "question":
      return "Has a question";
    case "finished":
      return "Finished";
    case "failed":
      return "Failed";
    case "master":
      return "The Master needs you";
    case "usage-limit": {
      if (event.resumesAt === undefined) return "Paused by a usage limit";
      const at = new Date(event.resumesAt);
      return `Paused until ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    }
  }
}

/** Approvals and questions are urgent (the high-importance channel); the rest is activity. */
export const pushChannel = (kind: PushKind): "approvals" | "activity" => (kind === "approval" || kind === "question" || kind === "master" ? "approvals" : "activity");

const titleOf = (session: SessionInfo | undefined): string => session?.title?.trim() || "Zomfy";

/**
 * The push an ask makes. A helper's ask names the thread it works for, as the desktop's notification
 * does (docs/specs/child-threads-report-home.md); it still opens the helper, where the ask waits.
 */
export function askEvent(request: acp.RequestPermissionRequest, session: SessionInfo | undefined, parent: SessionInfo | undefined): PushEvent | null {
  if (session?.origin === "workflow") return null;
  const toolName = request.toolCall._meta?.[CHAT_META.toolName];
  const kind: PushKind = session?.origin === "master" ? "master" : toolName === "AskUserQuestion" ? "question" : "approval";
  return { kind, sessionId: request.sessionId, title: titleOf(parent ?? session) };
}

/**
 * The pushes a chat's change makes: a turn that finished or failed, or a usage limit that paused it.
 * Helpers and workflow steps make none of their own (they report to the thread that started them).
 */
export function sessionEvents(before: SessionInfo | undefined, after: SessionInfo): PushEvent[] {
  if (!before || after.parentId || after.origin === "workflow" || after.archived) return [];
  const events: PushEvent[] = [];
  if (after.status === "error" && before.status !== "error") events.push({ kind: "failed", sessionId: after.id, title: titleOf(after) });
  else if (before.status === "working" && after.status === "idle") events.push({ kind: "finished", sessionId: after.id, title: titleOf(after) });
  if (after.autoResume && !before.autoResume) {
    events.push({ kind: "usage-limit", sessionId: after.id, title: titleOf(after), resumesAt: after.autoResume.fireAt });
  }
  return events;
}

export interface PushDevice {
  id: string;
  push?: { token: string; kinds: readonly PushKind[] };
}

/** Whether a device gets this event: it has a token, wants the kind, and does not show the chat now. */
export function wants(device: PushDevice, event: PushEvent, onScreen: string | null): boolean {
  if (!device.push) return false;
  if (!ALWAYS_PUSHED.includes(event.kind) && !device.push.kinds.includes(event.kind)) return false;
  return onScreen !== event.sessionId;
}

export const PER_CHAT_MS = 10_000;
export const PER_HOUR = 60;

/** At most one push per chat per 10 s and 60 an hour, per device; what is over is dropped and counted. */
export class PushLimiter {
  private readonly lastByChat = new Map<string, number>();
  private readonly sentAt = new Map<string, number[]>();
  dropped = 0;

  allow(deviceId: string, sessionId: string, now: number): boolean {
    const chatKey = `${deviceId}/${sessionId}`;
    const last = this.lastByChat.get(chatKey);
    const recent = (this.sentAt.get(deviceId) ?? []).filter((at) => now - at < 3_600_000);
    if ((last !== undefined && now - last < PER_CHAT_MS) || recent.length >= PER_HOUR) {
      this.dropped++;
      this.sentAt.set(deviceId, recent);
      return false;
    }
    this.lastByChat.set(chatKey, now);
    this.sentAt.set(deviceId, [...recent, now]);
    return true;
  }
}

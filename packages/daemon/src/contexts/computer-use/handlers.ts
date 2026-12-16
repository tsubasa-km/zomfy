// Computer use's daemon methods (docs/specs/computer-use.md): the host's status, allow switch and
// install, the window picker, a chat's switch and target, and Stop. Registering them also makes the
// `computer` MCP server serve this host's chats.

import { HARNESS_METHODS, type ComputerUseHostStatus } from "@zomfy/protocol";
import type { HandlerContext } from "../../handlers/handler-context.ts";
import { HARNESS_HOME } from "../../harness-home.ts";
import { log } from "../../log.ts";
import { hostPath } from "../../user-environment.ts";
import { ComputerUse } from "./computer-use.ts";
import { computerMcp } from "./computer-mcp-server.ts";
import { startDriver } from "./driver-client.ts";
import { installDriver, locateDriver } from "./driver-install.ts";
import { hasInteractiveDesktop, outOfReach } from "./windows-desktop.ts";
import { clickedByPointer, zomfyWindows } from "./zomfy-windows.ts";

function unavailable(): ComputerUseHostStatus["unavailable"] {
  if (process.platform !== "win32") return "not-windows";
  return hasInteractiveDesktop() ? null : "no-desktop";
}

export function registerComputerUseHandlers(ctx: HandlerContext): ComputerUse {
  const { handle, sessions, folders } = ctx;
  let cachedUnavailable: ComputerUseHostStatus["unavailable"] | undefined;
  const service = new ComputerUse({
    home: HARNESS_HOME,
    unavailable: () => (cachedUnavailable ??= unavailable()),
    locate: async () => locateDriver({ home: HARNESS_HOME, PATH: await hostPath() }),
    install: () => installDriver({ home: HARNESS_HOME }),
    startDriver,
    outOfReach,
    zomfyWindows,
    pointerClicks: clickedByPointer,
    session: (id) => sessions.get(id),
    updateSession: (id, patch) => sessions.update(id, patch),
    project: (id) => {
      const folderId = sessions.get(id)?.folderId;
      if (!folderId) return null;
      try {
        return folders.requireFolder(folderId).project;
      } catch {
        return null;
      }
    },
    ask: async (request, signal) => (await ctx.asks.ask(request, signal)).response,
    turnRunning: (id) => ctx.pendingTurns.has(id),
    abortTurn: (id) => ctx.pendingTurns.get(id)?.abort(),
    log,
  });
  // No call runs across a daemon restart: an activity saved by the last one is stale.
  for (const session of sessions.list()) {
    if (!session.computerUse?.activity) continue;
    const { activity: _stale, ...computerUse } = session.computerUse;
    sessions.update(session.id, { computerUse });
  }
  computerMcp.serve(service);
  void service.load().catch((error) => log(`computer use did not load: ${String(error)}`));

  handle(HARNESS_METHODS.computerUseStatus, () => service.refresh());
  handle(HARNESS_METHODS.computerUseInstall, () => service.install());
  handle(HARNESS_METHODS.computerUseSetAllowed, (p) => service.setAllowed(p.allowed === true));
  handle(HARNESS_METHODS.computerUseWindows, () => service.windows());
  handle(HARNESS_METHODS.computerUseThumbnail, async (p) => ({ png: await service.thumbnail(Number(p.pid), Number(p.windowId)) }));
  handle(HARNESS_METHODS.computerUseSetChat, (p) => service.setChat(p.sessionId, p.on === true));
  handle(HARNESS_METHODS.computerUsePick, (p) =>
    service.pick(p.sessionId, p.pick && p.pick !== "whole-screen" ? { pid: Number(p.pick.pid), windowId: Number(p.pick.windowId) } : p.pick),
  );
  handle(HARNESS_METHODS.computerUseStop, async (p) => ({ stopped: service.stop(p.sessionId) }));
  return service;
}

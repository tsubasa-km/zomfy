import { HARNESS_METHODS, HARNESS_NOTIFICATIONS, REMOTE_DEVICE_METHODS, isDeviceScope } from "@zomfy/protocol";
import type { ProjectRegistry } from "../project-registry.ts";
import type { RemoteGateway } from "../remote-gateway.ts";
import type { SessionRegistry } from "../session-registry.ts";
import type { TerminalManager } from "../terminal-manager.ts";
import type { Handle } from "./handler-context.ts";
import { log } from "../log.ts";

/**
 * What New host id needs beside the gateway: the host's identity and state, every client's ear, and the
 * threads and terminals of the floating folder, which is named after the host's id.
 */
export interface HostRenewDeps {
  folders: Pick<ProjectRegistry, "identity" | "snapshot" | "floatingFolderId">;
  sessions: Pick<SessionRegistry, "adoptFloatingFolder">;
  terminals: Pick<TerminalManager, "moveFolder">;
  broadcast: (method: string, params: unknown) => void;
}

/** Settings → Devices, and New host id. `listen` is false for a stdio daemon, which never opens the listener on its own. */
export function registerRemoteDeviceHandlers(handle: Handle, gateway: RemoteGateway, listen: boolean, host: HostRenewDeps): void {
  const ready = gateway.load(listen).catch((error) => log(`remote gateway failed to start: ${String(error)}`));

  handle(REMOTE_DEVICE_METHODS.devicesList, async () => {
    await ready;
    return gateway.snapshot();
  });
  handle(REMOTE_DEVICE_METHODS.devicesOffer, async (p) => {
    await ready;
    return gateway.offer(Array.isArray(p.scopes) ? p.scopes.filter(isDeviceScope) : undefined);
  });
  handle(REMOTE_DEVICE_METHODS.devicesRevoke, async (p) => {
    await ready;
    return gateway.revoke(String(p.deviceId));
  });
  handle(REMOTE_DEVICE_METHODS.devicesSetListener, async (p) => {
    await ready;
    return gateway.setListener(p.enabled === true, typeof p.port === "number" ? p.port : undefined);
  });
  // docs/specs/shared-host-identity.md, decision 6: a home copied to another machine gives two hosts
  // one id. The copy gets a new one; its phones know it by the old id and are forgotten (the relay too).
  handle(HARNESS_METHODS.hostRenewId, async () => {
    await ready;
    const floating = host.folders.floatingFolderId;
    host.folders.identity.renew();
    // Its floating folder takes the new id at once (docs/specs/floating-panel-without-project.md), so the
    // two hosts' floating panels part too; its threads and shells go with it.
    await host.sessions.adoptFloatingFolder(host.folders.floatingFolderId);
    host.terminals.moveFolder(floating, host.folders.floatingFolderId);
    for (const device of gateway.snapshot().devices) await gateway.revoke(device.id);
    const state = await host.folders.snapshot();
    host.broadcast(HARNESS_NOTIFICATIONS.stateChanged, state);
    return state.host;
  });
}

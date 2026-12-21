// Paired phones, wired once per daemon: the device store, the remote gateway (LAN and tailnet,
// docs/specs/mobile/pairing.md), the phone relay on the link the Master's connector keeps
// (docs/specs/mobile/relay.md), Settings → Devices, and the push notifier (docs/specs/mobile/push.md),
// which hears every ask and every change of the chats.

import type * as acp from "@agentclientprotocol/sdk";
import { REMOTE_DEVICE_NOTIFICATIONS, type SessionInfo } from "@zomfy/protocol";
import type { AskEveryClient } from "./ask-every-client.ts";
import { DeviceStore } from "./device-store.ts";
import { registerRemoteDeviceHandlers, type HostRenewDeps } from "./handlers/remote-device-handlers.ts";
import type { Handle } from "./handlers/handler-context.ts";
import { envVar, HARNESS_HOME } from "./harness-home.ts";
import { PhoneRelay } from "./phone-relay.ts";
import { PushNotifier } from "./push-notifier.ts";
import { relayChannels } from "./relay-channels.ts";
import { readRelayConfig } from "./relay-pairing.ts";
import { RemoteGateway } from "./remote-gateway.ts";

export interface PhonesDeps {
  app: acp.AgentApp;
  handle: Handle;
  broadcast: (method: string, params: unknown) => void;
  asks: Pick<AskEveryClient, "observe">;
  sessions: { get(id: string): SessionInfo | undefined; onChange(listener: (sessions: SessionInfo[]) => void): () => void } & HostRenewDeps["sessions"];
  /** This host's state: its id (phones pair with it), and the state every client hears after New host id. */
  folders: HostRenewDeps["folders"];
  /** The floating folder's shells, which follow it when New host id renames it. */
  terminals: HostRenewDeps["terminals"];
  /** A WebSocket daemon opens the listener when Settings says so; a stdio one never does. */
  listen: boolean;
  log: (message: string) => void;
}

export function startPhones(deps: PhonesDeps): void {
  const store = new DeviceStore();
  let relay: PhoneRelay | null = null;
  const hostId = () => deps.folders.identity.id;
  const gateway = new RemoteGateway({
    store,
    hostId,
    connect: (stream) => deps.app.connect(stream),
    onChange: (snapshot) => {
      deps.broadcast(REMOTE_DEVICE_NOTIFICATIONS.devicesChanged, snapshot);
      relay?.devicesChanged();
    },
    relayRoute: () => relay?.route() ?? null,
    // ZOMFY_REMOTE_BIND=127.0.0.1 keeps it on this computer (previews, the Android Emulator).
    ...(envVar("REMOTE_BIND") ? { bindHostname: envVar("REMOTE_BIND") } : {}),
  });
  relay = new PhoneRelay({ gateway, store, relayConfig: () => readRelayConfig(HARNESS_HOME), log: deps.log });
  relay.attach(relayChannels);
  registerRemoteDeviceHandlers(deps.handle, gateway, deps.listen, { folders: deps.folders, sessions: deps.sessions, terminals: deps.terminals, broadcast: deps.broadcast });

  const notifier = new PushNotifier({
    hostId,
    devices: () => (store.loaded ? store.list() : []),
    onScreen: (deviceId) => gateway.onScreen(deviceId),
    session: (id) => deps.sessions.get(id),
    send: (deviceId, push) => relay?.sendPush(deviceId, push) ?? false,
    log: deps.log,
  });
  deps.asks.observe(notifier);
  deps.sessions.onChange((sessions) => notifier.sessionsChanged(sessions));
}

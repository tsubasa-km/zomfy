import { afterEach, expect, test } from "bun:test";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HARNESS_METHODS, HARNESS_NOTIFICATIONS, toBase64Url, type HarnessState, type HostInfo } from "@zomfy/protocol";
import { DeviceStore } from "./device-store.ts";
import { registerRemoteDeviceHandlers } from "./handlers/remote-device-handlers.ts";
import { HostIdentity, hostInfo } from "./host-id.ts";
import { floatingFolderIdOf } from "./floating-folder.ts";
import { RemoteGateway } from "./remote-gateway.ts";

// New host id (docs/specs/shared-host-identity.md, decision 6), on temporary homes only.

const homes: string[] = [];
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true, maxRetries: 5 });
});

const phone = { id: "phone-1", name: "Pixel", model: null, publicKey: toBase64Url(new Uint8Array(32)), boxPublicKey: toBase64Url(new Uint8Array(32)), scopes: ["chats:read"], createdAt: 1, lastSeenAt: null };

async function host(home: string) {
  const identity = new HostIdentity(home);
  const store = new DeviceStore(join(home, "devices.json"), join(home, "box-key.json"));
  const gateway = new RemoteGateway({ store, hostId: () => identity.id, connect: () => ({ closed: Promise.resolve() }), onChange: () => undefined, interfaces: () => ({}) });
  const handlers = new Map<string, (params: unknown) => Promise<unknown>>();
  const heard: { method: string; params: unknown }[] = [];
  const folders = {
    identity,
    get floatingFolderId() {
      return floatingFolderIdOf(identity.id);
    },
    snapshot: async () => ({ host: hostInfo(identity.id), projects: [], folders: [], floatingFolderId: floatingFolderIdOf(identity.id), projectGroups: [] }) as HarnessState,
  };
  // The floating folder's threads and shells, as the session registry and terminal manager move them.
  const moved: { threadsTo: string[]; terminals: [string, string][] } = { threadsTo: [], terminals: [] };
  registerRemoteDeviceHandlers(
    ((method: string, run: (params: unknown) => Promise<unknown>) => void handlers.set(method, run)) as never,
    gateway,
    false,
    {
      folders,
      sessions: { adoptFloatingFolder: async (id) => void moved.threadsTo.push(id) },
      terminals: { moveFolder: (from, to) => void moved.terminals.push([from, to]) },
      broadcast: (method, params) => void heard.push({ method, params }),
    },
  );
  // Settings › Devices' list waits for the device store to load, as a window does.
  await handlers.get(HARNESS_METHODS.devicesList)!({});
  return { identity, store, gateway, handlers, heard, moved };
}

test("a copied home: the copy's New host id gives it its own id, forgets its phones and tells every window", async () => {
  const original = await mkdtemp(join(tmpdir(), "host-renew-"));
  const copy = await mkdtemp(join(tmpdir(), "host-renew-copy-"));
  homes.push(original, copy);
  await writeFile(join(original, "devices.json"), JSON.stringify({ version: 1, hostId: "gateway-id", listener: { enabled: false, port: 7802 }, devices: [phone] }));
  const first = await host(original);
  await cp(original, copy, { recursive: true });
  const second = await host(copy);
  expect(second.identity.id).toBe(first.identity.id);
  expect(second.gateway.snapshot().devices.map((d) => d.id)).toEqual(["phone-1"]);

  const info = (await second.handlers.get(HARNESS_METHODS.hostRenewId)!({})) as HostInfo;
  expect(info.id).not.toBe("gateway-id");
  expect(second.gateway.snapshot().hostId).toBe(info.id);
  expect(second.gateway.snapshot().devices).toEqual([]);
  expect(second.heard).toContainEqual({ method: HARNESS_NOTIFICATIONS.stateChanged, params: expect.objectContaining({ host: info }) });
  // Its floating folder takes the new id at once, its threads and shells with it, so the two panels part.
  expect(second.heard).toContainEqual({ method: HARNESS_NOTIFICATIONS.stateChanged, params: expect.objectContaining({ floatingFolderId: `floating-${info.id}` }) });
  expect(second.moved).toEqual({ threadsTo: [`floating-${info.id}`], terminals: [["floating-gateway-id", `floating-${info.id}`]] });
  expect(first.moved).toEqual({ threadsTo: [], terminals: [] });

  // The original keeps its id and its phone.
  expect(first.gateway.snapshot().hostId).toBe("gateway-id");
  expect(first.gateway.snapshot().devices.map((d) => d.id)).toEqual(["phone-1"]);
  first.gateway.stop();
  second.gateway.stop();
});

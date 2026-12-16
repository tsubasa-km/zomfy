import { afterEach, expect, test } from "bun:test";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HARNESS_METHODS, HARNESS_NOTIFICATIONS, toBase64Url, type HarnessState, type HostInfo } from "@zomfy/protocol";
import { DeviceStore } from "./device-store.ts";
import { registerRemoteDeviceHandlers } from "./handlers/remote-device-handlers.ts";
import { HostIdentity, hostInfo } from "./host-id.ts";
import { RemoteGateway } from "./remote-gateway.ts";

// New host id (docs/specs/shared-host-identity.md, decision 6), on temporary homes only.

const homes: string[] = [];
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true, maxRetries: 5 });
});

const phone = { id: "phone-1", name: "Pixel", model: null, publicKey: toBase64Url(new Uint8Array(32)), boxPublicKey: toBase64Url(new Uint8Array(32)), scopes: ["chats:read"], createdAt: 1, lastSeenAt: null };

async function host(home: string) {
  const identity = new HostIdentity(home);
  await identity.load();
  const store = new DeviceStore(join(home, "devices.json"), join(home, "box-key.json"));
  const gateway = new RemoteGateway({ store, hostId: () => identity.id, connect: () => ({ closed: Promise.resolve() }), onChange: () => undefined, interfaces: () => ({}) });
  const handlers = new Map<string, (params: unknown) => Promise<unknown>>();
  const heard: { method: string; params: unknown }[] = [];
  const folders = { identity, snapshot: async () => ({ host: hostInfo(identity.id), projects: [], folders: [], floatingFolderId: "floating", projectGroups: [] }) as HarnessState };
  registerRemoteDeviceHandlers(
    ((method: string, run: (params: unknown) => Promise<unknown>) => void handlers.set(method, run)) as never,
    gateway,
    false,
    { folders, broadcast: (method, params) => void heard.push({ method, params }) },
  );
  // Settings › Devices' list waits for the device store to load, as a window does.
  await handlers.get(HARNESS_METHODS.devicesList)!({});
  return { identity, store, gateway, handlers, heard };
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

  // The original keeps its id and its phone.
  expect(first.gateway.snapshot().hostId).toBe("gateway-id");
  expect(first.gateway.snapshot().devices.map((d) => d.id)).toEqual(["phone-1"]);
  first.gateway.stop();
  second.gateway.stop();
});

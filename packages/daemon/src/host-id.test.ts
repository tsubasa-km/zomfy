import { afterEach, expect, test } from "bun:test";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HostIdentity, hostInfo } from "./host-id.ts";

// Every home here is a temporary folder: the person's own ~/.zomfy is never read or written.
const homes: string[] = [];
afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true, maxRetries: 5 });
});
async function tempHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "host-id-"));
  homes.push(home);
  return home;
}

test("a new home makes an id once and keeps it in host.json", async () => {
  const home = await tempHome();
  const id = await new HostIdentity(home).load();
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(JSON.parse(await readFile(join(home, "host.json"), "utf8"))).toEqual({ id });
  expect(await new HostIdentity(home).load()).toBe(id);
});

test("the first start after the move adopts the phone gateway's id, so paired phones keep working", async () => {
  const home = await tempHome();
  await writeFile(join(home, "devices.json"), JSON.stringify({ version: 1, hostId: "gateway-id", listener: { enabled: false, port: 7802 }, devices: [] }));
  expect(await new HostIdentity(home).load()).toBe("gateway-id");
  // host.json is the one place from now on: a later devices.json does not change it.
  await writeFile(join(home, "devices.json"), JSON.stringify({ version: 1, hostId: "other", devices: [] }));
  expect(await new HostIdentity(home).load()).toBe("gateway-id");
});

test("a copied home gives two hosts one id; New host id gives the copy its own and leaves the original's", async () => {
  const original = await tempHome();
  const copy = await tempHome();
  const id = await new HostIdentity(original).load();
  await cp(original, copy, { recursive: true });
  const copied = new HostIdentity(copy);
  expect(await copied.load()).toBe(id);

  const renewed = await copied.renew();
  expect(renewed).not.toBe(id);
  expect(copied.id).toBe(renewed);
  expect(await new HostIdentity(copy).load()).toBe(renewed);
  expect(await new HostIdentity(original).load()).toBe(id);
});

test("the id is never read before it is loaded; the host's info carries it", async () => {
  const identity = new HostIdentity(await tempHome());
  expect(() => identity.id).toThrow();
  const id = await identity.load();
  expect(hostInfo(id).id).toBe(id);
  expect(hostInfo(id).label.length).toBeGreaterThan(0);
});

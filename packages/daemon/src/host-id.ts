// This host's id (docs/specs/shared-host-identity.md): a UUID the daemon keeps in its home's
// host.json and reports as HarnessState.host.id, the one id windows and phones both know it by.
// It was the phone gateway's id in devices.json; the first start after the move adopts that, once,
// so phones paired before keep working.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { HostId, HostInfo } from "@zomfy/protocol";
import { log } from "./log.ts";

interface HostFile {
  id: HostId;
}

const isHostFile = (value: unknown): value is HostFile =>
  typeof value === "object" && value !== null && typeof (value as HostFile).id === "string" && (value as HostFile).id.length > 0;

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`host id: ${path} could not be read (${String(error)})`);
    return null;
  }
}

/** This host as clients see it: its id and the daemon's own name for its machine. */
export function hostInfo(id: HostId): HostInfo {
  const distro = process.env.WSL_DISTRO_NAME;
  if (process.platform === "linux" && distro) return { id, label: `WSL: ${distro}`, platform: "linux" };
  return { id, label: process.platform === "win32" ? "Windows" : "This computer", platform: process.platform };
}

export class HostIdentity {
  private current: HostId | null = null;

  /** `home` is the daemon's home; tests pass a temporary one. */
  constructor(private readonly home: string) {}

  private get path(): string {
    return join(this.home, "host.json");
  }

  /** Reads host.json; with none, adopts the phone gateway's id from devices.json, else makes one. */
  async load(): Promise<HostId> {
    const saved = await readJson(this.path);
    if (isHostFile(saved)) return (this.current = saved.id);
    const devices = await readJson(join(this.home, "devices.json"));
    const adopted = typeof (devices as { hostId?: unknown } | null)?.hostId === "string" ? (devices as { hostId: string }).hostId : null;
    if (adopted) log("host id: adopted the phone gateway's id from devices.json");
    return this.save(adopted ?? crypto.randomUUID());
  }

  /** The id; `load` runs first, at the daemon's start. */
  get id(): HostId {
    if (this.current === null) throw new Error("The host id was read before it was loaded");
    return this.current;
  }

  /** A new id, for a home copied to another machine. */
  async renew(): Promise<HostId> {
    const next = await this.save(crypto.randomUUID());
    log("host id: renewed");
    return next;
  }

  private async save(id: HostId): Promise<HostId> {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path, `${JSON.stringify({ id } satisfies HostFile, null, 2)}\n`);
    return (this.current = id);
  }
}

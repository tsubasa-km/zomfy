// This host's id (docs/specs/shared-host-identity.md): a UUID the daemon keeps in its home's
// host.json and reports as HarnessState.host.id, the one id windows and phones both know it by.
// It was the phone gateway's id in devices.json; the first start after the move adopts that, once,
// so phones paired before keep working.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HostId, HostInfo } from "@zomfy/protocol";
import { log } from "./log.ts";

interface HostFile {
  id: HostId;
}

const isHostFile = (value: unknown): value is HostFile =>
  typeof value === "object" && value !== null && typeof (value as HostFile).id === "string" && (value as HostFile).id.length > 0;

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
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
  private current: HostId;

  /**
   * Reads host.json in `home` (tests pass a temporary one); with none, adopts the phone gateway's id
   * from devices.json, else makes one. Read at once, so the id is there whenever state is asked for.
   */
  constructor(private readonly home: string) {
    const saved = readJson(this.path);
    if (isHostFile(saved)) {
      this.current = saved.id;
      return;
    }
    const devices = readJson(join(home, "devices.json")) as { hostId?: unknown } | null;
    const adopted = typeof devices?.hostId === "string" ? devices.hostId : null;
    if (adopted) log("host id: adopted the phone gateway's id from devices.json");
    this.current = this.save(adopted ?? crypto.randomUUID());
  }

  private get path(): string {
    return join(this.home, "host.json");
  }

  get id(): HostId {
    return this.current;
  }

  /** A new id, for a home copied to another machine. */
  renew(): HostId {
    this.current = this.save(crypto.randomUUID());
    log("host id: renewed");
    return this.current;
  }

  private save(id: HostId): HostId {
    mkdirSync(this.home, { recursive: true });
    writeFileSync(this.path, `${JSON.stringify({ id } satisfies HostFile, null, 2)}\n`);
    return id;
  }
}

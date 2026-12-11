// Where the host's Cua Driver is, and installing the pinned one (docs/specs/computer-use.md,
// "Obtaining and pinning Cua Driver"). Zomfy never runs the driver's install script or its updater:
// it downloads the pinned release asset, checks its SHA-256 and unpacks it into a folder per version.

import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ComputerUseDriverState } from "@zomfy/protocol";
import { CUA_DRIVER_VERSION, DRIVER_ENV, driverAsset, driverAssetUrl, type DriverAsset } from "./pin.ts";

export interface LocatedDriver {
  state: ComputerUseDriverState;
  version: string | null;
  /** The program to run; null unless the state is `installed` or `path`. */
  path: string | null;
}

export interface DriverLocateDeps {
  /** The Zomfy home the pinned driver is installed under. */
  home: string;
  /** The host's full PATH, to find a driver the person installed. */
  PATH: string;
  /** `<program> --version`'s output; null when it does not run. */
  versionOf?: (program: string) => Promise<string | null>;
}

export function driverFolder(home: string, version = CUA_DRIVER_VERSION): string {
  return join(home, "tools", "cua-driver", version);
}

export function installedDriverPath(home: string): string {
  return join(driverFolder(home), "cua-driver.exe");
}

/** `cua-driver 0.73.7` → `0.73.7`. */
export function parseDriverVersion(output: string | null): string | null {
  return output?.match(/cua-driver\s+v?(\d+\.\d+\.\d+\S*)/)?.[1] ?? null;
}

async function runVersion(program: string): Promise<string | null> {
  try {
    const proc = Bun.spawn([program, "--version"], { stdout: "pipe", stderr: "ignore", env: { ...process.env, ...DRIVER_ENV } });
    const timer = setTimeout(() => proc.kill(), 10_000);
    const text = await new Response(proc.stdout).text();
    clearTimeout(timer);
    return (await proc.exited) === 0 ? text : null;
  } catch {
    return null;
  }
}

/** The pinned driver Zomfy installed, else one on PATH at the pinned version; another version is never run. */
export async function locateDriver({ home, PATH, versionOf = runVersion }: DriverLocateDeps): Promise<LocatedDriver> {
  const installed = installedDriverPath(home);
  if (existsSync(installed)) {
    const version = parseDriverVersion(await versionOf(installed));
    if (version === CUA_DRIVER_VERSION) return { state: "installed", version, path: installed };
  }
  const onPath = Bun.which("cua-driver", { PATH });
  if (onPath) {
    const version = parseDriverVersion(await versionOf(onPath));
    if (version === CUA_DRIVER_VERSION) return { state: "path", version, path: onPath };
    if (version) return { state: "path-other-version", version, path: null };
  }
  return { state: "missing", version: null, path: null };
}

export interface DriverInstallDeps {
  home: string;
  asset?: DriverAsset | null;
  /** Fetches the asset; the global fetch unless a test gives another. */
  download?: (url: string) => Promise<Response>;
  /** Unpacks a zip into a folder; Windows' own tar.exe unless a test gives another. */
  unzip?: (zip: string, into: string) => Promise<void>;
}

async function windowsUnzip(zip: string, into: string): Promise<void> {
  // Windows' bsdtar reads zip; Git's GNU tar on PATH does not, so call System32's by its path.
  const tar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  const proc = Bun.spawn([tar, "-xf", zip, "-C", into], { stdout: "ignore", stderr: "pipe" });
  const err = await new Response(proc.stderr).text();
  if ((await proc.exited) !== 0) throw new Error(`Could not unpack Cua Driver: ${err.trim() || "tar failed"}`);
}

/** Downloads the pinned asset, refuses it unless its SHA-256 matches, and unpacks it into the version's folder. */
export async function installDriver({ home, asset = driverAsset(), download = fetch, unzip = windowsUnzip }: DriverInstallDeps): Promise<string> {
  if (!asset) throw new Error(`Cua Driver ${CUA_DRIVER_VERSION} has no Windows build for ${process.arch}.`);
  const parent = join(home, "tools", "cua-driver");
  await mkdir(parent, { recursive: true });
  const stamp = `${process.pid}-${Date.now()}`;
  const zip = join(parent, `.download-${stamp}.zip`);
  const unpacked = join(parent, `.unpack-${stamp}`);
  try {
    const res = await download(driverAssetUrl(asset));
    if (!res.ok || !res.body) throw new Error(`Downloading Cua Driver failed: HTTP ${res.status}`);
    const hasher = new Bun.CryptoHasher("sha256");
    const sink = Bun.file(zip).writer();
    for await (const chunk of res.body) {
      hasher.update(chunk);
      sink.write(chunk);
    }
    await sink.end();
    const sha256 = hasher.digest("hex");
    if (sha256 !== asset.sha256) throw new Error(`The downloaded Cua Driver does not match the pinned SHA-256 (got ${sha256}).`);
    await mkdir(unpacked, { recursive: true });
    await unzip(zip, unpacked);
    const from = join(unpacked, asset.folder);
    if (!existsSync(join(from, "cua-driver.exe"))) throw new Error("The Cua Driver download holds no cua-driver.exe.");
    const target = driverFolder(home);
    await rm(target, { recursive: true, force: true });
    await rename(from, target);
    return installedDriverPath(home);
  } finally {
    await rm(zip, { force: true });
    await rm(unpacked, { recursive: true, force: true });
  }
}

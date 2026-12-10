// The one Cua Driver release this Zomfy release runs (docs/specs/computer-use.md, decision 7). Moving
// the pin means checking the spec's acceptance against the new release first; the hashes are the
// release assets' SHA-256 as GitHub reports them and the release's SHA256SUMS lists them.

export const CUA_DRIVER_VERSION = "0.73.7";

export interface DriverAsset {
  /** The release asset's file name. */
  name: string;
  sha256: string;
  /** The folder the zip holds the driver in. */
  folder: string;
}

const ASSETS: Record<string, DriverAsset> = {
  x64: {
    name: `cua-driver-rs-${CUA_DRIVER_VERSION}-windows-x86_64.zip`,
    sha256: "d8a984cfad3207abab60fdf80e14b9aeefb81f7676d6f71941611efa264abf7c",
    folder: `cua-driver-rs-${CUA_DRIVER_VERSION}-windows-x86_64`,
  },
  arm64: {
    name: `cua-driver-rs-${CUA_DRIVER_VERSION}-windows-arm64.zip`,
    sha256: "7f69ba4c47dfbd23951e7fb568b865aad355e9235172a1557a8b703a0319dfe0",
    folder: `cua-driver-rs-${CUA_DRIVER_VERSION}-windows-arm64`,
  },
};

/** The asset for this Windows machine's architecture; null on another architecture. */
export function driverAsset(arch: string = process.arch): DriverAsset | null {
  return ASSETS[arch] ?? null;
}

export function driverAssetUrl(asset: DriverAsset): string {
  return `https://github.com/trycua/cua/releases/download/cua-driver-rs-v${CUA_DRIVER_VERSION}/${asset.name}`;
}

/**
 * The environment every Cua Driver process Zomfy starts runs with: no product telemetry, no update
 * check, and no `run_script` (a program the agent writes would act outside the checks of each call).
 */
export const DRIVER_ENV: Record<string, string> = {
  CUA_DRIVER_RS_TELEMETRY_ENABLED: "0",
  DO_NOT_TRACK: "1",
  CUA_DRIVER_RS_UPDATE_CHECK: "0",
  CUA_DRIVER_DISABLE_RUN_SCRIPT: "1",
};

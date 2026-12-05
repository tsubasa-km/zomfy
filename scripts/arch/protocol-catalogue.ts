#!/usr/bin/env bun
/**
 * Catalogue of the daemon<->client protocol: every method and notification constant in
 * packages/protocol/src (`*_METHODS = { … }`, `*_NOTIFICATIONS = { … }`), and where each one is
 * referenced in the daemon, desktop, mobile and relay sources. Desktop files that are stores
 * (`stores/*`, `*-store.ts`) are listed again in their own column.
 *
 *   bun scripts/arch/protocol-catalogue.ts [--out .arch-out]
 *
 * A reference is `CONST.key` (or `HARNESS_METHODS.key` / `HARNESS_NOTIFICATIONS.key`) or the wire
 * string as a literal. In the daemon a reference inside `handle(` is a handler; other references
 * are emitters or callers.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findRepoRoot, isTestFile, stripComments } from "./import-graph.ts";

interface Entry {
  constName: string;
  key: string;
  wire: string;
  kind: "method" | "notification";
  file: string;
}

const repo = findRepoRoot(process.cwd());
const toPosix = (p: string) => p.split("\\").join("/");

function protocolEntries(): Entry[] {
  const dir = join(repo, "packages/protocol/src");
  const out: Entry[] = [];
  const glob = new Bun.Glob("*.ts");
  for (const name of [...glob.scanSync(dir)].sort()) {
    if (isTestFile(name)) continue;
    const text = stripComments(readFileSync(join(dir, name), "utf8"));
    for (const m of text.matchAll(/export const (\w+_(METHODS|NOTIFICATIONS))\s*=\s*\{([^}]*)\}/g)) {
      const body = m[3]!;
      for (const e of body.matchAll(/(\w+)\s*:\s*['"]([^'"]+)['"]/g)) {
        out.push({
          constName: m[1]!,
          key: e[1]!,
          wire: e[2]!,
          kind: m[2] === "METHODS" ? "method" : "notification",
          file: `packages/protocol/src/${name}`,
        });
      }
    }
  }
  return out;
}

interface Source {
  path: string;
  text: string;
}

function sources(pkg: string, dirs: string[]): Source[] {
  const files: Source[] = [];
  for (const d of dirs) {
    const glob = new Bun.Glob("**/*.{ts,tsx}");
    for (const f of glob.scanSync({ cwd: join(repo, pkg, d) })) {
      const path = toPosix(join(pkg, d, f));
      if (isTestFile(path) || path.includes("node_modules")) continue;
      files.push({ path, text: stripComments(readFileSync(join(repo, path), "utf8")) });
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

function refRegex(e: Entry): RegExp {
  const consts = [e.constName, e.kind === "method" ? "HARNESS_METHODS" : "HARNESS_NOTIFICATIONS"];
  return new RegExp(`(?:\\b(?:${consts.join("|")})\\.${e.key}\\b|['"\`]${escape(e.wire)}['"\`])`);
}

const entries = protocolEntries();
const daemon = sources("packages/daemon", ["src"]);
const desktop = sources("apps/desktop", ["src"]);
const mobile = sources("apps/mobile", ["src", "app"]);
const relay = [...sources("apps/relay", ["src"]), ...sources("packages/relay-contract", ["src"])];

const isStore = (p: string) => /(^|\/)stores\/|-store\.ts$/.test(p);

const wireCount = new Map<string, number>();
for (const e of entries) wireCount.set(e.wire, (wireCount.get(e.wire) ?? 0) + 1);

const rows = entries.map((e) => {
  const re = refRegex(e);
  const handleRe = new RegExp(`handle\\(\\s*(?:${re.source})`);
  const dFiles = daemon.filter((s) => re.test(s.text));
  return {
    ...e,
    duplicateWire: (wireCount.get(e.wire) ?? 0) > 1,
    daemonHandlers: dFiles.filter((s) => handleRe.test(s.text)).map((s) => s.path),
    daemonOther: dFiles.filter((s) => !handleRe.test(s.text)).map((s) => s.path),
    desktop: desktop.filter((s) => re.test(s.text)).map((s) => s.path),
    mobile: mobile.filter((s) => re.test(s.text)).map((s) => s.path),
    relay: relay.filter((s) => re.test(s.text)).map((s) => s.path),
  };
});

const short = (p: string) => p.replace(/^packages\/daemon\/src\//, "").replace(/^apps\/desktop\/src\//, "").replace(/^apps\/mobile\//, "");
const list = (xs: string[]) => (xs.length ? xs.map((x) => `\`${short(x)}\``).join(", ") : "—");

const L: string[] = [];
L.push("# Protocol catalogue", "");
L.push(`${entries.filter((e) => e.kind === "method").length} methods and ${entries.filter((e) => e.kind === "notification").length} notifications in ${new Set(entries.map((e) => e.file)).size} protocol files.`, "");
const byFile = new Map<string, typeof rows>();
for (const r of rows) {
  if (!byFile.has(r.file)) byFile.set(r.file, []);
  byFile.get(r.file)!.push(r);
}
for (const [file, rs] of byFile) {
  L.push(`## \`${file}\``, "", "| Kind | Wire name | Daemon handler | Daemon emitters / callers | Desktop | Desktop stores calling it | Mobile |", "|---|---|---|---|---|---|---|");
  for (const r of rs) {
    const stores = r.desktop.filter((f) => isStore(f));
    L.push(
      `| ${r.kind === "method" ? "M" : "N"} | \`${r.wire}\`${r.duplicateWire ? " (dup)" : ""} | ${list(r.daemonHandlers)} | ${list(r.daemonOther)} | ${list(r.desktop)} | ${list(stores)} | ${list(r.mobile)} |`,
    );
  }
  L.push("");
}
const unhandled = rows.filter((r) => r.kind === "method" && r.daemonHandlers.length === 0);
const unused = rows.filter((r) => r.desktop.length === 0 && r.mobile.length === 0 && r.relay.length === 0);
L.push("## Methods with no `handle(` in the daemon", "", ...unhandled.map((r) => `- \`${r.wire}\` — other daemon refs: ${list(r.daemonOther)}`), "");
L.push("## Entries no client references", "", ...unused.map((r) => `- ${r.kind} \`${r.wire}\``), "");

const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1]! : ".arch-out";
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "protocol-catalogue.json"), JSON.stringify(rows, null, 2) + "\n");
writeFileSync(join(out, "protocol-catalogue.md"), L.join("\n") + "\n");
console.log(`${rows.length} entries, ${unhandled.length} methods without a daemon handler, ${unused.length} unused by clients → ${out}/protocol-catalogue.{json,md}`);

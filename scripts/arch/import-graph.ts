#!/usr/bin/env bun
/**
 * Deterministic import graph of one package directory.
 *
 *   bun scripts/arch/import-graph.ts <package-dir> [--src <sub-dir>] [--out <dir>] [--tests] [--top <n>]
 *
 * Writes <out>/<name>.import-graph.json and <out>/<name>.import-graph.md (default out: .arch-out/).
 * The parser is a small scanner (no dependencies): it blanks comments, then reads
 * `import … from`, `export … from`, side-effect `import '…'`, `import('…')` and `require('…')`.
 * Specifiers resolve against the package's tsconfig `paths` (e.g. `@/*`) and the workspace
 * packages `@zomfy/*` (via their package.json `main`). Edges to other workspace packages are
 * recorded as external edges, not as nodes of this graph. Output is sorted, so two runs on the
 * same tree give byte-identical files.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve, sep } from "node:path";

export type ImportKind = "value" | "type" | "dynamic" | "side-effect" | "require";

export interface Edge {
  from: string;
  to: string;
  kinds: ImportKind[];
}

export interface ExternalEdge {
  from: string;
  /** `@zomfy/protocol` for workspace packages, the bare package name for npm packages. */
  to: string;
  workspace: boolean;
  /** Repo-relative file the workspace import lands on, when it could be resolved. */
  target?: string;
}

export interface ModuleInfo {
  path: string;
  lines: number;
  fanIn: number;
  fanOut: number;
  /** Fan-in counting only value imports (type-only imports removed). */
  valueFanIn: number;
  valueFanOut: number;
  externalImports: number;
  test: boolean;
}

export interface Graph {
  package: string;
  root: string;
  generatedFrom: string;
  options: { includeTests: boolean };
  modules: ModuleInfo[];
  edges: Edge[];
  external: ExternalEdge[];
  unresolved: { from: string; specifier: string }[];
  /** Strongly connected components with more than one member (import cycles), all edges. */
  cycles: string[][];
  /** Cycles left when type-only imports are ignored (the ones that matter at runtime). */
  valueCycles: string[][];
  folders: { from: string; to: string; count: number }[];
}

const SOURCE_EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs"];
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".expo", ".wrangler", "coverage", "target", ".turbo"]);

const toPosix = (p: string) => p.split("\\").join("/");

export function isTestFile(path: string): boolean {
  return /(^|\/)(__tests__|__mocks__|test|tests|fixtures)\//.test(path) || /\.(test|spec|fixture|scenario)\.[cm]?[jt]sx?$/.test(path);
}

/** Replace comments with spaces, keeping string and template literal contents intact. */
export function stripComments(src: string): string {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  // Stack of template-literal brace depths, so `${ … }` code inside templates is scanned as code.
  const tpl: number[] = [];
  let braceDepth = 0;
  let prevSignificant = "";
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    if (c === "/" && d === "*") {
      out.push("  ");
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        out.push(src[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push("  ");
        i += 2;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      out.push(c);
      i++;
      while (i < n && src[i] !== q && src[i] !== "\n") {
        if (src[i] === "\\") {
          out.push(src[i]!, src[i + 1] ?? "");
          i += 2;
          continue;
        }
        out.push(src[i]!);
        i++;
      }
      if (i < n) out.push(src[i++]!);
      prevSignificant = q;
      continue;
    }
    if (c === "`" || (c === "}" && tpl.length > 0 && tpl[tpl.length - 1] === braceDepth)) {
      if (c === "}") tpl.pop();
      out.push(c);
      i++;
      while (i < n && src[i] !== "`") {
        if (src[i] === "\\") {
          out.push(src[i]!, src[i + 1] ?? "");
          i += 2;
          continue;
        }
        if (src[i] === "$" && src[i + 1] === "{") {
          out.push("${");
          i += 2;
          tpl.push(braceDepth);
          break;
        }
        out.push(src[i]!);
        i++;
      }
      if (i < n && src[i] === "`") out.push(src[i++]!);
      prevSignificant = "`";
      continue;
    }
    if (c === "/" && /[(,=:[!&|?{};+\-*%<>~^]$|^$|return$|typeof$/.test(prevSignificant)) {
      // Regular expression literal: copy to the closing slash so `//` inside is not a comment.
      out.push(c);
      i++;
      let inClass = false;
      while (i < n && src[i] !== "\n") {
        const ch = src[i]!;
        out.push(ch);
        i++;
        if (ch === "\\") {
          out.push(src[i] ?? "");
          i++;
          continue;
        }
        if (ch === "[") inClass = true;
        else if (ch === "]") inClass = false;
        else if (ch === "/" && !inClass) break;
      }
      prevSignificant = "/";
      continue;
    }
    if (c === "{") braceDepth++;
    else if (c === "}") braceDepth--;
    out.push(c);
    if (!/\s/.test(c)) {
      if (/[A-Za-z0-9_$]/.test(c)) {
        // Track the last word so `return /re/` is seen as a regex.
        let j = i;
        while (j > 0 && /[A-Za-z0-9_$]/.test(src[j - 1]!)) j--;
        prevSignificant = src.slice(j, i + 1);
      } else prevSignificant = c;
    }
    i++;
  }
  return out.join("");
}

export interface RawImport {
  specifier: string;
  kind: ImportKind;
}

export function parseImports(source: string): RawImport[] {
  const code = stripComments(source);
  const found: RawImport[] = [];
  const fromRe = /(^|[^\w$.])(import|export)\s+(type\s+)?([^'"`;]*?)\s*from\s*(['"])([^'"\n]+)\5/g;
  for (const m of code.matchAll(fromRe)) {
    const typeKw = Boolean(m[3]);
    const clause = m[4] ?? "";
    // `import { type A, type B }` with every name type-only is a type import too.
    const named = /^\{([^}]*)\}$/.exec(clause.trim());
    const allTypeNamed =
      named !== null &&
      named[1]!.split(",").map((s) => s.trim()).filter(Boolean).length > 0 &&
      named[1]!.split(",").map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith("type "));
    found.push({ specifier: m[6]!, kind: typeKw || allTypeNamed ? "type" : "value" });
  }
  for (const m of code.matchAll(/(^|[;\n}])\s*import\s*(['"])([^'"\n]+)\2/g)) {
    found.push({ specifier: m[3]!, kind: "side-effect" });
  }
  for (const m of code.matchAll(/(^|[^\w$.])import\s*\(\s*(['"])([^'"\n]+)\2\s*\)/g)) {
    found.push({ specifier: m[3]!, kind: "dynamic" });
  }
  for (const m of code.matchAll(/(^|[^\w$.])require\s*\(\s*(['"])([^'"\n]+)\2\s*\)/g)) {
    found.push({ specifier: m[3]!, kind: "require" });
  }
  // `typeof import("x")` in type positions.
  for (const m of code.matchAll(/typeof\s+import\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g)) {
    const idx = found.findIndex((f) => f.specifier === m[2] && f.kind === "dynamic");
    if (idx >= 0) found[idx] = { specifier: m[2]!, kind: "type" };
  }
  return found;
}

function readJsonc(path: string): any {
  const text = stripComments(readFileSync(path, "utf8")).replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(text);
}

export function findRepoRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, "package.json"))) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        if (pkg.workspaces) return dir;
      } catch {}
    }
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
}

export function workspacePackages(repoRoot: string): Map<string, { dir: string; entry: string | null }> {
  const map = new Map<string, { dir: string; entry: string | null }>();
  const root = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  const globs: string[] = Array.isArray(root.workspaces) ? root.workspaces : (root.workspaces?.packages ?? []);
  for (const g of globs) {
    const base = g.replace(/\/\*$/, "");
    const abs = join(repoRoot, base);
    if (!existsSync(abs)) continue;
    const dirs = g.endsWith("/*") ? readdirSync(abs).map((d) => join(abs, d)) : [abs];
    for (const d of dirs) {
      const pj = join(d, "package.json");
      if (!existsSync(pj)) continue;
      const pkg = JSON.parse(readFileSync(pj, "utf8"));
      const main = pkg.main ?? pkg.module ?? pkg.types;
      map.set(pkg.name, { dir: d, entry: main ? join(d, main) : null });
    }
  }
  return map;
}

function walk(dir: string, acc: string[]) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
    const abs = join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, acc);
    else if (SOURCE_EXT.some((e) => name.endsWith(e)) && !name.endsWith(".d.ts")) acc.push(abs);
  }
}

function tryFile(base: string): string | null {
  const candidates = [base, ...SOURCE_EXT.map((e) => base + e), ...SOURCE_EXT.map((e) => join(base, "index" + e))];
  // `./x.js` written for ESM output often means `./x.ts`.
  if (/\.[cm]?js$/.test(base)) candidates.push(base.replace(/\.[cm]?js$/, ".ts"), base.replace(/\.[cm]?js$/, ".tsx"));
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/** Tarjan's algorithm, iterative, over nodes in sorted order so the result is deterministic. */
export function stronglyConnected(nodes: string[], adj: Map<string, string[]>): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  for (const start of nodes) {
    if (idx.has(start)) continue;
    const work: { v: string; i: number }[] = [{ v: start, i: 0 }];
    idx.set(start, index);
    low.set(start, index);
    index++;
    stack.push(start);
    onStack.add(start);
    while (work.length) {
      const top = work[work.length - 1]!;
      const next = adj.get(top.v) ?? [];
      if (top.i < next.length) {
        const w = next[top.i++]!;
        if (!idx.has(w)) {
          idx.set(w, index);
          low.set(w, index);
          index++;
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(top.v, Math.min(low.get(top.v)!, idx.get(w)!));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1]!.v;
          low.set(parent, Math.min(low.get(parent)!, low.get(top.v)!));
        }
        if (low.get(top.v) === idx.get(top.v)) {
          const comp: string[] = [];
          let w: string;
          do {
            w = stack.pop()!;
            onStack.delete(w);
            comp.push(w);
          } while (w !== top.v);
          if (comp.length > 1) out.push(comp.sort());
        }
      }
    }
  }
  return out.sort((a, b) => b.length - a.length || a[0]!.localeCompare(b[0]!));
}

export function folderOf(path: string, depth: number): string {
  const parts = path.split("/");
  parts.pop();
  return parts.length === 0 ? "." : parts.slice(0, depth).join("/");
}

export function buildGraph(pkgDir: string, opts: { src?: string; includeTests?: boolean; folderDepth?: number } = {}): Graph {
  const repoRoot = findRepoRoot(pkgDir);
  const absPkg = resolve(pkgDir);
  const pkgJson = existsSync(join(absPkg, "package.json")) ? JSON.parse(readFileSync(join(absPkg, "package.json"), "utf8")) : {};
  const srcDirs = opts.src
    ? [join(absPkg, opts.src)]
    : existsSync(join(absPkg, "src"))
      ? [join(absPkg, "src"), ...(existsSync(join(absPkg, "app")) ? [join(absPkg, "app")] : [])]
      : [absPkg];
  const files: string[] = [];
  for (const d of srcDirs) walk(d, files);
  const includeTests = opts.includeTests ?? false;
  const rel = (abs: string) => toPosix(relative(absPkg, abs));
  const repoRel = (abs: string) => toPosix(relative(repoRoot, abs));
  const kept = files.filter((f) => includeTests || !isTestFile(rel(f))).sort();
  const nodeSet = new Set(kept.map(rel));

  let paths: Record<string, string[]> = {};
  let baseUrl = absPkg;
  const tsconfigPath = join(absPkg, "tsconfig.json");
  if (existsSync(tsconfigPath)) {
    try {
      const tc = readJsonc(tsconfigPath);
      paths = tc.compilerOptions?.paths ?? {};
      if (tc.compilerOptions?.baseUrl) baseUrl = join(absPkg, tc.compilerOptions.baseUrl);
    } catch {}
  }
  const workspaces = workspacePackages(repoRoot);

  const edgeMap = new Map<string, Set<ImportKind>>();
  const external: ExternalEdge[] = [];
  const unresolved: { from: string; specifier: string }[] = [];
  const lines = new Map<string, number>();

  for (const abs of kept) {
    const from = rel(abs);
    const text = readFileSync(abs, "utf8");
    lines.set(from, text.split("\n").length - (text.endsWith("\n") ? 1 : 0));
    for (const imp of parseImports(text)) {
      // Bundler queries such as Vite's `./x.worker?worker` name the same file.
      const spec = imp.specifier.replace(/\?[^/]*$/, "");
      let target: string | null = null;
      if (spec.startsWith(".")) {
        target = tryFile(join(dirname(abs), spec));
      } else {
        for (const [pattern, subs] of Object.entries(paths).sort()) {
          const star = pattern.endsWith("*");
          const prefix = star ? pattern.slice(0, -1) : pattern;
          if (star ? spec.startsWith(prefix) : spec === pattern) {
            const rest = star ? spec.slice(prefix.length) : "";
            for (const s of subs) {
              target = tryFile(join(baseUrl, s.replace("*", rest)));
              if (target) break;
            }
            if (target) break;
          }
        }
        if (!target) {
          const ws = [...workspaces.keys()].find((name) => spec === name || spec.startsWith(name + "/"));
          if (ws) {
            const info = workspaces.get(ws)!;
            const sub = spec.slice(ws.length + 1);
            const landed = sub ? tryFile(join(info.dir, sub)) : info.entry ? tryFile(info.entry) : null;
            if (landed && (landed + sep).startsWith(absPkg + sep)) {
              target = landed; // a package importing itself by name
            } else {
              external.push({ from, to: ws, workspace: true, ...(landed ? { target: repoRel(landed) } : {}) });
              continue;
            }
          }
        }
        if (!target) {
          if (spec.startsWith("@/") || spec.startsWith("~/")) {
            unresolved.push({ from, specifier: spec });
          } else {
            const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!;
            external.push({ from, to: name, workspace: false });
          }
          continue;
        }
      }
      if (!target) {
        unresolved.push({ from, specifier: spec });
        continue;
      }
      const to = rel(target);
      if (!nodeSet.has(to)) {
        // Lands on a file outside the scanned set (a test helper, a JSON file, a config).
        if (!to.startsWith("..")) {
          if (/\.(ts|tsx|js|jsx|mjs|cts|mts)$/.test(to) && !isTestFile(to)) unresolved.push({ from, specifier: spec });
          continue;
        }
        external.push({ from, to: repoRel(target), workspace: true, target: repoRel(target) });
        continue;
      }
      if (to === from) continue;
      const key = from + "\u0000" + to;
      if (!edgeMap.has(key)) edgeMap.set(key, new Set());
      edgeMap.get(key)!.add(imp.kind);
    }
  }

  const edges: Edge[] = [...edgeMap.entries()]
    .map(([k, kinds]) => {
      const [from, to] = k.split("\u0000") as [string, string];
      return { from, to, kinds: [...kinds].sort() };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const isValueEdge = (e: Edge) => e.kinds.some((k) => k !== "type");

  const nodes = [...nodeSet].sort();
  const adj = new Map<string, string[]>();
  const valueAdj = new Map<string, string[]>();
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from)!.push(e.to);
    // Dynamic imports load lazily, so they do not form a load-time cycle; keep value + require + side-effect.
    if (e.kinds.some((k) => k === "value" || k === "require" || k === "side-effect")) {
      if (!valueAdj.has(e.from)) valueAdj.set(e.from, []);
      valueAdj.get(e.from)!.push(e.to);
    }
  }
  const cycles = stronglyConnected(nodes, adj);
  const valueCycles = stronglyConnected(nodes, valueAdj);

  const extCount = new Map<string, number>();
  for (const x of external) extCount.set(x.from, (extCount.get(x.from) ?? 0) + 1);
  const modules: ModuleInfo[] = nodes.map((p) => ({
    path: p,
    lines: lines.get(p) ?? 0,
    fanIn: edges.filter((e) => e.to === p).length,
    fanOut: edges.filter((e) => e.from === p).length,
    valueFanIn: edges.filter((e) => e.to === p && isValueEdge(e)).length,
    valueFanOut: edges.filter((e) => e.from === p && isValueEdge(e)).length,
    externalImports: extCount.get(p) ?? 0,
    test: isTestFile(p),
  }));

  const depth = opts.folderDepth ?? 2;
  const folderMap = new Map<string, number>();
  for (const e of edges) {
    const a = folderOf(e.from, depth);
    const b = folderOf(e.to, depth);
    if (a === b) continue;
    const k = a + "\u0000" + b;
    folderMap.set(k, (folderMap.get(k) ?? 0) + 1);
  }
  const folders = [...folderMap.entries()]
    .map(([k, count]) => {
      const [from, to] = k.split("\u0000") as [string, string];
      return { from, to, count };
    })
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const dedupe = <T>(xs: T[]) => [...new Map(xs.map((x) => [JSON.stringify(x), x])).values()];
  return {
    package: pkgJson.name ?? basename(absPkg),
    root: repoRel(absPkg) || ".",
    generatedFrom: srcDirs.map(repoRel).join(", "),
    options: { includeTests },
    modules,
    edges,
    external: dedupe(external).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
    unresolved: dedupe(unresolved).sort((a, b) => a.from.localeCompare(b.from) || a.specifier.localeCompare(b.specifier)),
    cycles,
    valueCycles,
    folders,
  };
}

export function renderMarkdown(g: Graph, top = 25): string {
  const L: string[] = [];
  const totalLines = g.modules.reduce((s, m) => s + m.lines, 0);
  L.push(`# Import graph: ${g.package}`, "");
  L.push(`Scanned: \`${g.generatedFrom}\` (tests ${g.options.includeTests ? "included" : "excluded"}).`, "");
  L.push("| Measure | Value |", "|---|---|");
  L.push(`| Modules | ${g.modules.length} |`);
  L.push(`| Lines | ${totalLines} |`);
  L.push(`| Internal edges | ${g.edges.length} (${g.edges.filter((e) => e.kinds.every((k) => k === "type")).length} type-only) |`);
  const wsExt = g.external.filter((x) => x.workspace);
  L.push(`| Imports of other workspace packages | ${wsExt.length} |`);
  L.push(`| Cycles (SCCs > 1, all edges) | ${g.cycles.length}, largest ${g.cycles[0]?.length ?? 0} |`);
  L.push(`| Cycles without type-only and dynamic imports | ${g.valueCycles.length}, largest ${g.valueCycles[0]?.length ?? 0} |`);
  L.push(`| Unresolved specifiers | ${g.unresolved.length} |`, "");

  const table = (title: string, rows: ModuleInfo[], cols: (keyof ModuleInfo)[]) => {
    L.push(`## ${title}`, "", `| Module | ${cols.join(" | ")} |`, `|---|${cols.map(() => "---").join("|")}|`);
    for (const m of rows) L.push(`| \`${m.path}\` | ${cols.map((c) => String(m[c])).join(" | ")} |`);
    L.push("");
  };
  const by = (k: keyof ModuleInfo) => [...g.modules].sort((a, b) => (b[k] as number) - (a[k] as number) || a.path.localeCompare(b.path));
  table(`Top ${top} fan-in`, by("fanIn").slice(0, top), ["fanIn", "valueFanIn", "fanOut", "lines"]);
  table(`Top ${top} fan-out`, by("fanOut").slice(0, top), ["fanOut", "valueFanOut", "fanIn", "lines"]);
  table(`Top ${top} by lines`, by("lines").slice(0, top), ["lines", "fanIn", "fanOut"]);

  const cyc = (title: string, cs: string[][]) => {
    L.push(`## ${title}`, "");
    if (cs.length === 0) L.push("None.", "");
    cs.forEach((c, i) => {
      L.push(`${i + 1}. ${c.length} modules: ${c.map((m) => `\`${m}\``).join(", ")}`);
    });
    L.push("");
  };
  cyc("Cycles (all imports)", g.cycles);
  cyc("Cycles at load time (value, side-effect and require imports only)", g.valueCycles);

  L.push("## Folder-level edges", "", "| From | To | Imports |", "|---|---|---|");
  for (const f of g.folders.slice(0, 60)) L.push(`| \`${f.from}\` | \`${f.to}\` | ${f.count} |`);
  if (g.folders.length > 60) L.push(`| … | ${g.folders.length - 60} more | |`);
  L.push("");

  const wsCount = new Map<string, number>();
  for (const x of wsExt) wsCount.set(x.to, (wsCount.get(x.to) ?? 0) + 1);
  L.push("## Imports of other workspace packages", "", "| Package | Importing files |", "|---|---|");
  for (const [k, v] of [...wsCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) L.push(`| \`${k}\` | ${v} |`);
  L.push("");
  const npm = new Map<string, number>();
  for (const x of g.external.filter((x) => !x.workspace)) npm.set(x.to, (npm.get(x.to) ?? 0) + 1);
  L.push("## npm and runtime packages", "", "| Package | Importing files |", "|---|---|");
  for (const [k, v] of [...npm.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40)) L.push(`| \`${k}\` | ${v} |`);
  L.push("");
  if (g.unresolved.length) {
    L.push("## Unresolved", "");
    for (const u of g.unresolved.slice(0, 50)) L.push(`- \`${u.from}\` → \`${u.specifier}\``);
    L.push("");
  }
  return L.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const includeTests = args.includes("--tests");
  if (includeTests) args.splice(args.indexOf("--tests"), 1);
  const src = flag("--src");
  const out = flag("--out") ?? ".arch-out";
  const top = Number(flag("--top") ?? 25);
  const depth = Number(flag("--depth") ?? 2);
  const pkgDir = args[0];
  if (!pkgDir) {
    console.error("usage: bun scripts/arch/import-graph.ts <package-dir> [--src <dir>] [--out <dir>] [--tests] [--top <n>] [--depth <n>]");
    process.exit(2);
  }
  const g = buildGraph(pkgDir, { src, includeTests, folderDepth: depth });
  mkdirSync(out, { recursive: true });
  const name = g.root.replace(/[\\/]/g, "-");
  writeFileSync(join(out, `${name}.import-graph.json`), JSON.stringify(g, null, 2) + "\n");
  writeFileSync(join(out, `${name}.import-graph.md`), renderMarkdown(g, top) + "\n");
  console.log(
    `${g.package}: ${g.modules.length} modules, ${g.edges.length} edges, ${g.cycles.length} cycles (${g.valueCycles.length} at load time), ${g.unresolved.length} unresolved → ${posix.join(toPosix(out), name)}.import-graph.{json,md}`,
  );
}

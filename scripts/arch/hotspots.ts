#!/usr/bin/env bun
/**
 * Hotspots and change coupling from git history.
 *
 *   bun scripts/arch/hotspots.ts [pathspec …] [--days 60] [--out .arch-out] [--name <name>]
 *        [--top 30] [--min-shared 5] [--max-files 30] [--tests] [--until <rev-or-date>]
 *
 * Per file that exists now: commits in the last N days, commits all time, lines, and a hotspot
 * score (commits in the window x lines). Change coupling: pairs of files committed together, with
 * the shared commit count and a degree = shared / average(commits of each), as code-maat computes
 * it. Merge commits are skipped; commits touching more than --max-files code files are skipped for
 * coupling (mass renames and reformatting would pair everything with everything). History is read
 * up to HEAD (or --until), and "now" is the date of that commit, so a rerun on the same commit gives
 * the same result.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTestFile } from "./import-graph.ts";

const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|rs)$/;

export interface FileStat {
  path: string;
  package: string;
  lines: number;
  recent: number;
  total: number;
  score: number;
}

export interface Pair {
  a: string;
  b: string;
  shared: number;
  revsA: number;
  revsB: number;
  degree: number;
  crossPackage: boolean;
}

export function packageOf(path: string): string {
  const parts = path.split("/");
  if ((parts[0] === "apps" || parts[0] === "packages") && parts.length > 2) return `${parts[0]}/${parts[1]}`;
  return parts.length > 1 ? parts[0]! : ".";
}

function git(args: string[]): string {
  const r = Bun.spawnSync(["git", "-c", "core.quotepath=off", ...args], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString();
}

interface Commit {
  hash: string;
  time: number;
  files: string[];
}

function readCommits(rev: string, pathspec: string[]): Commit[] {
  const out = git(["log", rev, "--no-merges", "--no-renames", "--name-only", "--format=@@%H %ct", "--", ...pathspec]);
  const commits: Commit[] = [];
  let cur: Commit | null = null;
  for (const line of out.split("\n")) {
    if (line.startsWith("@@")) {
      const [hash, time] = line.slice(2).split(" ");
      cur = { hash: hash!, time: Number(time) * 1000, files: [] };
      commits.push(cur);
    } else if (line.trim() && cur) cur.files.push(line.trim());
  }
  return commits;
}

export function analyse(opts: {
  pathspec: string[];
  days: number;
  includeTests: boolean;
  minShared: number;
  maxFiles: number;
  until: string;
}) {
  const rev = opts.until;
  const headTime = Number(git(["log", "-1", "--format=%ct", rev]).trim()) * 1000;
  const since = headTime - opts.days * 86_400_000;
  const keep = (p: string) => CODE.test(p) && (opts.includeTests || !isTestFile(p)) && !/(^|\/)i18n\//.test(p);
  const existing = new Set(
    git(["ls-tree", "-r", "--name-only", rev, "--", ...opts.pathspec])
      .split("\n")
      .filter((p) => p && keep(p)),
  );
  const commits = readCommits(rev, opts.pathspec).map((c) => ({ ...c, files: c.files.filter((f) => existing.has(f)) }));

  const recent = new Map<string, number>();
  const total = new Map<string, number>();
  for (const c of commits) {
    for (const f of c.files) {
      total.set(f, (total.get(f) ?? 0) + 1);
      if (c.time >= since) recent.set(f, (recent.get(f) ?? 0) + 1);
    }
  }
  const files: FileStat[] = [...existing].sort().map((path) => {
    const text = existsSync(path) ? readFileSync(path, "utf8") : git(["show", `${rev}:${path}`]);
    const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
    const r = recent.get(path) ?? 0;
    return { path, package: packageOf(path), lines, recent: r, total: total.get(path) ?? 0, score: r * lines };
  });

  const shared = new Map<string, number>();
  let skipped = 0;
  for (const c of commits) {
    const fs = [...new Set(c.files)].sort();
    if (fs.length < 2) continue;
    if (fs.length > opts.maxFiles) {
      skipped++;
      continue;
    }
    for (let i = 0; i < fs.length; i++) {
      for (let j = i + 1; j < fs.length; j++) {
        const k = fs[i] + "\u0000" + fs[j];
        shared.set(k, (shared.get(k) ?? 0) + 1);
      }
    }
  }
  const pairs: Pair[] = [];
  for (const [k, n] of shared) {
    if (n < opts.minShared) continue;
    const [a, b] = k.split("\u0000") as [string, string];
    const revsA = total.get(a) ?? 0;
    const revsB = total.get(b) ?? 0;
    pairs.push({
      a,
      b,
      shared: n,
      revsA,
      revsB,
      degree: Math.round((n / ((revsA + revsB) / 2)) * 100) / 100,
      crossPackage: packageOf(a) !== packageOf(b),
    });
  }
  pairs.sort((x, y) => y.shared - x.shared || y.degree - x.degree || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
  return {
    rev: git(["rev-parse", "--short", rev]).trim(),
    headDate: new Date(headTime).toISOString().slice(0, 10),
    days: opts.days,
    pathspec: opts.pathspec,
    commits: commits.length,
    commitsSkippedForCoupling: skipped,
    options: { includeTests: opts.includeTests, minShared: opts.minShared, maxFiles: opts.maxFiles },
    files,
    pairs,
  };
}

export type Hotspots = ReturnType<typeof analyse>;

export function renderMarkdown(h: Hotspots, top = 30): string {
  const L: string[] = [];
  L.push(`# Hotspots: ${h.pathspec.length ? h.pathspec.join(", ") : "whole repo"}`, "");
  L.push(
    `At \`${h.rev}\` (${h.headDate}); window ${h.days} days; ${h.commits} non-merge commits touch these files; ${h.commitsSkippedForCoupling} commits with more than ${h.options.maxFiles} code files left out of coupling. Tests ${h.options.includeTests ? "included" : "excluded"}, translation files excluded.`,
    "",
  );
  const hot = [...h.files].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, top);
  L.push(`## Top ${top} hotspots (commits in ${h.days} days x lines)`, "", `| File | Commits ${h.days}d | Commits all | Lines | Score |`, "|---|---|---|---|---|");
  for (const f of hot) L.push(`| \`${f.path}\` | ${f.recent} | ${f.total} | ${f.lines} | ${f.score} |`);
  L.push("");
  const churn = [...h.files].sort((a, b) => b.recent - a.recent || a.path.localeCompare(b.path)).slice(0, top);
  L.push(`## Top ${top} by churn`, "", `| File | Commits ${h.days}d | Lines |`, "|---|---|---|");
  for (const f of churn) L.push(`| \`${f.path}\` | ${f.recent} | ${f.lines} |`);
  L.push("");
  const pairTable = (title: string, ps: Pair[]) => {
    L.push(`## ${title}`, "", "| File A | File B | Shared commits | Degree |", "|---|---|---|---|");
    for (const p of ps) L.push(`| \`${p.a}\` (${p.revsA}) | \`${p.b}\` (${p.revsB}) | ${p.shared} | ${Math.round(p.degree * 100)}% |`);
    L.push("");
  };
  pairTable(`Top ${top} change-coupled pairs (min ${h.options.minShared} shared commits)`, h.pairs.slice(0, top));
  pairTable(`Top ${top} pairs across packages`, h.pairs.filter((p) => p.crossPackage).slice(0, top));
  const byPkg = new Map<string, number>();
  for (const p of h.pairs.filter((p) => p.crossPackage)) {
    const k = [p.a, p.b].map((x) => x.split("/").slice(0, 2).join("/")).sort().join(" <-> ");
    byPkg.set(k, (byPkg.get(k) ?? 0) + p.shared);
  }
  L.push("## Cross-package coupling by package pair (sum of shared commits over coupled pairs)", "", "| Packages | Shared |", "|---|---|");
  for (const [k, v] of [...byPkg.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) L.push(`| ${k} | ${v} |`);
  L.push("");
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
  const days = Number(flag("--days") ?? 60);
  const out = flag("--out") ?? ".arch-out";
  const top = Number(flag("--top") ?? 30);
  const minShared = Number(flag("--min-shared") ?? 5);
  const maxFiles = Number(flag("--max-files") ?? 30);
  const until = flag("--until") ?? "HEAD";
  const name = flag("--name") ?? (args.length ? args.join("+").replace(/[\\/]/g, "-") : "repo");
  const h = analyse({ pathspec: args, days, includeTests, minShared, maxFiles, until });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${name}.hotspots.json`), JSON.stringify(h, null, 2) + "\n");
  writeFileSync(join(out, `${name}.hotspots.md`), renderMarkdown(h, top) + "\n");
  console.log(`${name}: ${h.files.length} files, ${h.commits} commits, ${h.pairs.length} coupled pairs → ${join(out, name)}.hotspots.{json,md}`);
}

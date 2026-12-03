#!/usr/bin/env bun
/**
 * Groups the daemon's modules into components (by what they do, as of 2026-12-03) and measures the
 * dependencies between the components from the import graph.
 *
 *   bun scripts/arch/daemon-components.ts [--out .arch-out]
 *
 * The rules below are the as-is grouping used in docs/refactor/as-is/daemon-components.md; the
 * first rule that matches a path wins. A module no rule matches is reported as "unassigned".
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildGraph, findRepoRoot, stronglyConnected } from "./import-graph.ts";

export const DAEMON_COMPONENTS: { name: string; match: RegExp }[] = [
  { name: "Composition root", match: /^src\/(main|harness-agent|websocket-server|connection-clients|ask-every-client)\.ts$/ },
  { name: "Handlers", match: /^src\/handlers\// },
  { name: "Foundations", match: /^src\/(log|harness-home|replace-file|process-tree|user-environment|text-encodings|folder-paths|safe-remove|host-trash|step-path-guard)\.ts$/ },
  { name: "Claude adapter", match: /^src\/(claude-|live-claude-queries)/ },
  { name: "Codex adapter", match: /^src\/codex-/ },
  { name: "ACP adapter", match: /^src\/acp-/ },
  { name: "Agent launch & catalog", match: /^src\/(chat-agent-|tui-agent-|cli-conversations|agent-conversations|agent-handoff|usage-limit|prompt-cache-ttl)/ },
  {
    name: "Sessions & turns",
    match:
      /^src\/(session-|thread-title|thread-mentions|conversation-messages|stopped-tool-calls|transcript-compaction|turn-|held-wake-ups|background-task-marks|child-reports|requester-consult|ask-user-question|chat-attachment-files|mention-|mcp-mentions|secret-redaction)/,
  },
  { name: "Manager tools & split work", match: /^src\/(manager-|mcp-ready|project-agent-tools|terminal-agent-tools|split-|worktree-claims|worktree-finish)/ },
  { name: "Workspaces, worktrees & git", match: /^src\/(workspace-|worktree-|repo-|git-|project-hooks|project-catalog|orca-import|legacy-home-retire)/ },
  { name: "Hosting (GitHub/GitLab)", match: /^src\/(hosting-|github-hosting|gitlab-hosting|hosted-review-git|project-accounts|commit-message-generator)/ },
  { name: "Terminals & ports", match: /^src\/(terminal-|inline-terminal-store|listening-ports|quick-command-store)/ },
  { name: "LSP", match: /^src\/lsp-/ },
  { name: "Workflows & automations", match: /^src\/(workflow-|automation-|cron-next)/ },
  { name: "Bots & connectors", match: /^src\/(bot-|connector-)/ },
  { name: "Remote, relay & phone", match: /^src\/(relay-|phone-relay|remote-gateway|device-store|ssh-connections)/ },
  { name: "Settings, skills, plugins, secrets", match: /^src\/(host-settings|bundled-skills|skill-discovery|plugin-|secret-service|todo-store|favicons)/ },
];

export function componentOf(path: string): string {
  return DAEMON_COMPONENTS.find((c) => c.match.test(path))?.name ?? "unassigned";
}

if (import.meta.main) {
  const repo = findRepoRoot(process.cwd());
  const g = buildGraph(join(repo, "packages/daemon"));
  const comps = new Map<string, { files: string[]; lines: number; external: Set<string> }>();
  for (const m of g.modules) {
    const c = componentOf(m.path);
    if (!comps.has(c)) comps.set(c, { files: [], lines: 0, external: new Set() });
    comps.get(c)!.files.push(m.path);
    comps.get(c)!.lines += m.lines;
  }
  for (const x of g.external) comps.get(componentOf(x.from))?.external.add(x.to);
  const edgeCount = new Map<string, number>();
  const valueEdge = new Map<string, number>();
  for (const e of g.edges) {
    const a = componentOf(e.from);
    const b = componentOf(e.to);
    if (a === b) continue;
    const k = `${a}\u0000${b}`;
    edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
    if (e.kinds.some((k2) => k2 !== "type")) valueEdge.set(k, (valueEdge.get(k) ?? 0) + 1);
  }
  const names = [...comps.keys()].sort();
  const adj = new Map<string, string[]>();
  for (const k of edgeCount.keys()) {
    const [a, b] = k.split("\u0000") as [string, string];
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a)!.push(b);
  }
  for (const v of adj.values()) v.sort();
  const sccs = stronglyConnected(names, adj);
  const valueAdj = new Map<string, string[]>();
  for (const k of valueEdge.keys()) {
    const [a, b] = k.split("\u0000") as [string, string];
    if (!valueAdj.has(a)) valueAdj.set(a, []);
    valueAdj.get(a)!.push(b);
  }
  for (const v of valueAdj.values()) v.sort();
  const valueSccs = stronglyConnected(names, valueAdj);
  const result = {
    components: names.map((n) => ({ name: n, files: comps.get(n)!.files, lines: comps.get(n)!.lines, external: [...comps.get(n)!.external].sort() })),
    edges: [...edgeCount.entries()]
      .map(([k, count]) => {
        const [from, to] = k.split("\u0000") as [string, string];
        return { from, to, count, value: valueEdge.get(k) ?? 0 };
      })
      .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
    componentCycles: sccs,
    valueComponentCycles: valueSccs,
  };
  const L: string[] = ["# Daemon components", "", "| Component | Files | Lines |", "|---|---|---|"];
  for (const c of result.components) L.push(`| ${c.name} | ${c.files.length} | ${c.lines} |`);
  L.push("", "## Component edges (imports, value imports)", "", "| From | To | Imports | Value |", "|---|---|---|---|");
  for (const e of result.edges) L.push(`| ${e.from} | ${e.to} | ${e.count} | ${e.value} |`);
  L.push("", "## Component-level cycles", "", ...sccs.map((s) => `- ${s.join(", ")}`), "");
  L.push("## Component-level cycles over value imports", "", ...valueSccs.map((s) => `- ${s.join(", ")}`), "");
  const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1]! : ".arch-out";
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "daemon-components.json"), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(join(out, "daemon-components.md"), L.join("\n") + "\n");
  console.log(`${result.components.length} components, ${result.edges.length} edges, ${sccs.length} component cycles → ${out}/daemon-components.{json,md}`);
}

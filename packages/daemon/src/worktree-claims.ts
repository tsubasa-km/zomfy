import type { Project, Workspace } from "@zomfy/protocol";
import { realpathSync } from "node:fs";
import type { PathGuard } from "./step-path-guard.ts";
import { layoutPrompt, repoMain } from "./repo-layout.ts";

// One chat, one worktree: a chat sees its project's other worktrees but changes only its own. To
// change another, it asks that worktree's chat (send_prompt), or claims it while every chat there is
// idle; the claim lasts until the claiming turn ends, and meanwhile the owners may only read.

export interface ClaimDeps {
  projectWorkspaces(): { workspace: Workspace; project: Project }[];
  /** Chats in a workspace and whether each has a turn running or waiting on the person. */
  chatsIn(workspaceId: string): { id: string; busy: boolean }[];
  /** False for worktrees left out of the chat's instructions (split_work's parts, which come and go). */
  listed?(workspaceId: string): boolean;
}

export class WorktreeClaims {
  /** Claimed workspace id → the claiming session. */
  private claims = new Map<string, string>();

  constructor(private deps: ClaimDeps) {}

  private siblings(workspaceId: string | null): { workspace: Workspace; project: Project }[] {
    const all = this.deps.projectWorkspaces();
    const own = all.find((w) => w.workspace.id === workspaceId);
    if (!own) return [];
    return all.filter((w) => w.project.id === own.project.id && w.workspace.id !== workspaceId);
  }

  /** Read-only guards for the session's turn, checked on every tool call so a claim applies at once. */
  guards(sessionId: string, workspaceId: string | null): PathGuard[] {
    const ownPath = this.deps.projectWorkspaces().find((w) => w.workspace.id === workspaceId)?.workspace.path;
    const others = this.siblings(workspaceId)
      .filter((w) => this.claims.get(w.workspace.id) !== sessionId)
      // Worktrees kept inside the main checkout: guarding the checkout would fence this chat out of its own.
      .filter((w) => !ownPath || !spellings(ownPath).some((own) => spellings(w.workspace.path).some((root) => inside(own, root))))
      .flatMap(({ workspace }) =>
        spellings(workspace.path).map((path) => ({
        path,
        name: label(workspace),
        allow: "read" as const,
        reason: `Zomfy: ${workspace.path} is ${label(workspace)}, another chat's worktree: read it, but change only your own folder. Ask its chat with send_prompt, or call claim_worktree (workspace id ${workspace.id}) while every chat there is idle.`,
        })),
      );
    const holder = workspaceId ? this.claims.get(workspaceId) : undefined;
    const found = this.deps.projectWorkspaces().find((w) => w.workspace.id === workspaceId);
    const own = found?.workspace;
    // docs/specs/multi-repo-projects.md: links in the thread's own folder are read-only, and so are the
    // main checkouts they reach. A checkout holds the thread's worktrees, so it cannot be fenced by
    // path; the agent's instructions say it is read-only.
    if (own?.layout && found) {
      for (const repo of own.layout.repos.filter((r) => r.mode === "link")) {
        const reason = `Zomfy: ${repo.folder} is a read-only link to the main checkout of ${repo.path}; changing it would change the main checkout. Call claim_worktree with repo "${repo.path}" to get a worktree of it on your branch.`;
        others.push({ path: repo.folder, name: repo.path, allow: "read", reason });
      }
      for (const repo of own.layout.repos.filter((r) => r.mode === "link")) {
        others.push({ path: repoMain(found.project, repo.path), name: repo.path, allow: "read", reason: `Zomfy: ${repoMain(found.project, repo.path)} is the main checkout of ${repo.path}; read it, but change only your own worktree.` });
      }
    }
    // Another chat holds this worktree for now: wait for it rather than edit underneath it.
    if (!holder || holder === sessionId || !own) return others;
    const reason = "Zomfy: another chat has claimed this worktree for its current turn; wait for it to finish before changing files.";
    return [...others, ...spellings(own.path).map((path) => ({ path, name: label(own), allow: "read" as const, reason }))];
  }

  /** What the chat should know about the worktrees around it, or null outside a multi-worktree project. */
  prompt(workspaceId: string | null): string | null {
    const found = this.deps.projectWorkspaces().find((w) => w.workspace.id === workspaceId);
    const layout = found ? layoutPrompt(found.project, found.workspace) : null;
    const rest = this.siblingPrompt(workspaceId);
    return [layout, rest].filter((p): p is string => !!p).join("\n\n") || null;
  }

  private siblingPrompt(workspaceId: string | null): string | null {
    const siblings = this.siblings(workspaceId).filter((w) => this.deps.listed?.(w.workspace.id) !== false);
    if (siblings.length === 0) return null;
    const own = this.deps.projectWorkspaces().find((w) => w.workspace.id === workspaceId)?.workspace;
    const lines =siblings.map(({ workspace }) => `- ${label(workspace)}: ${workspace.path} (workspace id ${workspace.id})`);
    return [
      "Zomfy: this project has other worktrees, each worked on by its own chat. You may read them to understand related work:",
      ...lines,
      "Change files only in your own folder. To change another worktree, ask its chat with the harness tool send_prompt (find it with list_sessions), or, when every chat there is idle, call claim_worktree with its workspace id and edit it until your turn ends.",
      ...(own && !own.isPrimary
        ? ["This worktree is yours alone. When the work the person asked for is done, verified and committed, call finish_worktree to bring it home; it merges or opens a pull request as the project is set up."]
        : []),
    ].join("\n");
  }

  claim(sessionId: string, sessionWorkspaceId: string | null, workspaceId: string): string {
    const target = this.siblings(sessionWorkspaceId).find((w) => w.workspace.id === workspaceId);
    if (!target) throw new Error("That workspace is not another worktree of this chat's project.");
    const holder = this.claims.get(workspaceId);
    if (holder && holder !== sessionId) throw new Error("Another chat has claimed that worktree; ask its chat with send_prompt instead.");
    const busy = this.deps.chatsIn(workspaceId).filter((c) => c.busy);
    if (busy.length > 0) throw new Error(`A chat there is working or waiting on the person; ask it with send_prompt (session ${busy[0]!.id}).`);
    this.claims.set(workspaceId, sessionId);
    return `Claimed ${label(target.workspace)} (${target.workspace.path}) until this turn ends.`;
  }

  /** The claiming turn ended: its worktrees go back to their chats. */
  release(sessionId: string): void {
    for (const [workspaceId, holder] of this.claims) if (holder === sessionId) this.claims.delete(workspaceId);
  }
}

/** The path as stored and as the file system spells it: Windows 8.3 names (SUZUKI~1) reach the same folder. */
function spellings(path: string): string[] {
  try {
    const real = realpathSync.native(path);
    return real === path ? [path] : [path, real];
  } catch {
    return [path];
  }
}

function inside(path: string, root: string): boolean {
  const norm = (p: string) => {
    const full = p.replace(/\\/g, "/").replace(/\/+$/, "");
    return process.platform === "win32" ? full.toLowerCase() : full;
  };
  return norm(path).startsWith(`${norm(root)}/`);
}

function label(workspace: Workspace): string {
  return workspace.isPrimary ? "the main checkout" : (workspace.branch ?? workspace.displayName ?? workspace.name);
}

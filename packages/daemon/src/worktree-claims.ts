import type { Project, Folder } from "@zomfy/protocol";
import { realpathSync } from "node:fs";
import type { PathGuard } from "./step-path-guard.ts";
import { layoutPrompt, repoMain } from "./repo-layout.ts";

// One chat, one worktree: a chat sees its project's other worktrees but changes only its own. To
// change another, it asks that worktree's chat (send_prompt), or claims it while every chat there is
// idle; the claim lasts until the claiming turn ends, and meanwhile the owners may only read.

export interface ClaimDeps {
  projectFolders(): { folder: Folder; project: Project }[];
  /** Chats in a workspace and whether each has a turn running or waiting on the person. */
  chatsIn(folderId: string): { id: string; busy: boolean }[];
  /** False for worktrees left out of the chat's instructions (split_work's parts, which come and go). */
  listed?(folderId: string): boolean;
}

export class WorktreeClaims {
  /** Claimed workspace id → the claiming session. */
  private claims = new Map<string, string>();

  constructor(private deps: ClaimDeps) {}

  private siblings(folderId: string | null): { folder: Folder; project: Project }[] {
    const all = this.deps.projectFolders();
    const own = all.find((w) => w.folder.id === folderId);
    if (!own) return [];
    return all.filter((w) => w.project.id === own.project.id && w.folder.id !== folderId);
  }

  /** Every folder of the project, for a helper that may not edit it (docs/specs/split-work.md, "Without worktrees"). */
  private wholeProject(folderId: string | null): PathGuard[] {
    const all = this.deps.projectFolders();
    const project = all.find((w) => w.folder.id === folderId)?.project;
    if (!project) return [];
    const reason = "Zomfy: you are a helper that may not change this project's files, here or in its other worktrees. Describe the change in your result instead; the chat you work for makes it.";
    return all
      .filter((w) => w.project.id === project.id)
      .flatMap(({ folder }) => spellings(folder.path).map((path) => ({ path, name: label(folder), allow: "read" as const, reason })));
  }

  /**
   * Read-only guards for the session's turn, checked on every tool call so a claim applies at once.
   * `readsOnly`: the chat may not edit the project at all, its own folder included.
   */
  guards(sessionId: string, folderId: string | null, readsOnly = false): PathGuard[] {
    if (readsOnly) return this.wholeProject(folderId);
    const ownPath = this.deps.projectFolders().find((w) => w.folder.id === folderId)?.folder.path;
    const others = this.siblings(folderId)
      .filter((w) => this.claims.get(w.folder.id) !== sessionId)
      // Worktrees kept inside the main checkout: guarding the checkout would fence this chat out of its own.
      .filter((w) => !ownPath || !spellings(ownPath).some((own) => spellings(w.folder.path).some((root) => inside(own, root))))
      .flatMap(({ folder: folder }) =>
        spellings(folder.path).map((path) => ({
        path,
        name: label(folder),
        allow: "read" as const,
        reason: `Zomfy: ${folder.path} is ${label(folder)}, another chat's worktree: read it, but change only your own folder. Ask its chat with send_prompt, or call claim_worktree (folder id ${folder.id}) while every chat there is idle.`,
        })),
      );
    const holder = folderId ? this.claims.get(folderId) : undefined;
    const found = this.deps.projectFolders().find((w) => w.folder.id === folderId);
    const own = found?.folder;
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
  prompt(folderId: string | null): string | null {
    const found = this.deps.projectFolders().find((w) => w.folder.id === folderId);
    const layout = found ? layoutPrompt(found.project, found.folder) : null;
    const rest = this.siblingPrompt(folderId);
    return [layout, rest].filter((p): p is string => !!p).join("\n\n") || null;
  }

  private siblingPrompt(folderId: string | null): string | null {
    const siblings = this.siblings(folderId).filter((w) => this.deps.listed?.(w.folder.id) !== false);
    if (siblings.length === 0) return null;
    const own = this.deps.projectFolders().find((w) => w.folder.id === folderId)?.folder;
    const lines =siblings.map(({ folder: folder }) => `- ${label(folder)}: ${folder.path} (folder id ${folder.id})`);
    return [
      "Zomfy: this project has other worktrees, each worked on by its own chat. You may read them to understand related work:",
      ...lines,
      "Change files only in your own folder. To change another worktree, ask its chat with the harness tool send_prompt (find it with list_sessions), or, when every chat there is idle, call claim_worktree with its folder id and edit it until your turn ends.",
      ...(own && !own.isPrimary
        ? ["This worktree is yours alone. When the work the person asked for is done, verified and committed, call finish_worktree to bring it home; it merges or opens a pull request as the project is set up."]
        : []),
    ].join("\n");
  }

  claim(sessionId: string, sessionFolderId: string | null, folderId: string): string {
    const target = this.siblings(sessionFolderId).find((w) => w.folder.id === folderId);
    if (!target) throw new Error("That workspace is not another worktree of this chat's project.");
    const holder = this.claims.get(folderId);
    if (holder && holder !== sessionId) throw new Error("Another chat has claimed that worktree; ask its chat with send_prompt instead.");
    const busy = this.deps.chatsIn(folderId).filter((c) => c.busy);
    if (busy.length > 0) throw new Error(`A chat there is working or waiting on the person; ask it with send_prompt (session ${busy[0]!.id}).`);
    this.claims.set(folderId, sessionId);
    return `Claimed ${label(target.folder)} (${target.folder.path}) until this turn ends.`;
  }

  /** The claiming turn ended: its worktrees go back to their chats. */
  release(sessionId: string): void {
    for (const [folderId, holder] of this.claims) if (holder === sessionId) this.claims.delete(folderId);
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

function label(folder: Folder): string {
  return folder.isPrimary ? "the main checkout" : (folder.branch ?? folder.displayName ?? folder.name);
}

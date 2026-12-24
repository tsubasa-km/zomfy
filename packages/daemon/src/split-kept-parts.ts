import type { Folder, Project, RemoveFolderParams } from "@zomfy/protocol";
import { git } from "./git-cli.ts";
import { log } from "./log.ts";
import type { SessionRecord } from "./session-registry.ts";
import type { SplitStore } from "./split-store.ts";

// Taking away the worktrees split_work made for its parts: a merged one with its branch and helper,
// and the kept ones once the chat has brought their work in. Nothing that holds work is ever removed.

export interface KeptPartsDeps {
  sessions: {
    get(id: string): SessionRecord | undefined;
    all(): SessionRecord[];
    removeFolder(folderId: string): Promise<void>;
  };
  folders: {
    requireFolder(id: string): { folder: Folder; project: Project };
    removeFolder(params: RemoveFolderParams): Promise<void>;
  };
  /** Running turns by session id. */
  pendingTurns: Map<string, AbortController>;
  releaseFinishedTurn(sessionId: string): Promise<void>;
  closeTerminals(folderId: string): void;
  runArchiveHook(project: Project, path: string): Promise<void>;
  store: SplitStore;
}

export class KeptParts {
  constructor(private readonly deps: KeptPartsDeps) {}

  /** Kept parts the chat has still to bring in or tidy away. */
  count(sessionId: string): number {
    return this.deps.store.keptFor(sessionId).filter((k) => this.exists(k.folderId)).length;
  }

  /** Removes a part's worktree, its branch (merged into the chat's, so checked from the chat's folder) and its helper. */
  async remove(folder: Folder, project: Project, parentPath: string, helper: string | undefined): Promise<void> {
    // A finished turn may still hold the folder open; on Windows the removal would fail.
    if (this.chatsIn(folder.id).some((chat) => this.deps.pendingTurns.has(chat.id))) {
      throw new Error(`a chat is working in ${folder.path}, so it was kept.`);
    }
    if (helper) await this.deps.releaseFinishedTurn(helper);
    for (const chat of this.chatsIn(folder.id)) await this.deps.releaseFinishedTurn(chat.id);
    // Checked before the archive hook tears anything down: git would refuse to remove it anyway.
    if ((await git(folder.path, ["status", "--porcelain"])).trim()) throw new Error(`${folder.path} has uncommitted changes, so it was kept.`);
    // A commit made there after the merge (the person asked its chat for more) is not in the chat's
    // branch: the worktree stays rather than leaving that commit on a branch no one looks at.
    if (folder.branch) {
      const merged = await git(parentPath, ["merge-base", "--is-ancestor", folder.branch, "HEAD"], { quiet: true }).then(() => true, () => false);
      if (!merged) throw new Error(`${folder.branch} has commits your branch does not have, so its worktree was kept.`);
    }
    this.deps.closeTerminals(folder.id);
    await this.deps.runArchiveHook(project, folder.path);
    await this.deps.folders.removeFolder({ folderId: folder.id });
    await this.deps.sessions.removeFolder(folder.id);
    if (folder.branch) {
      // -d refuses a branch that is not merged into the chat's branch: nothing is ever lost this way.
      await git(parentPath, ["branch", "-d", "--", folder.branch], { quiet: true }).catch((error) => log(`kept branch ${folder.branch}: ${String(error)}`));
    }
    await this.deps.store.unkeep(folder.id);
    await this.deps.store.forgetWorktree(folder.id);
  }

  /** Removes the kept parts the chat has since brought into its branch; says what is left. */
  async tidy(caller: string): Promise<string> {
    const session = this.deps.sessions.get(caller);
    if (!session?.folderId) return "Nothing to tidy.";
    const { folder: parent, project } = this.deps.folders.requireFolder(session.folderId);
    const removed: string[] = [];
    const left: string[] = [];
    for (const part of this.deps.store.keptFor(caller)) {
      if (!this.exists(part.folderId)) {
        await this.deps.store.unkeep(part.folderId);
        continue;
      }
      const { folder: folder } = this.deps.folders.requireFolder(part.folderId);
      const helperBusy = this.chatsIn(folder.id).some((s) => this.deps.pendingTurns.has(s.id));
      const merged =
        !!folder.branch &&
        (await git(parent.path, ["merge-base", "--is-ancestor", folder.branch, "HEAD"], { quiet: true }).then(
          () => true,
          () => false,
        ));
      const clean = !(await git(folder.path, ["status", "--porcelain"]).then((s) => s.trim().length > 0, () => true));
      if (merged && clean && !helperBusy) {
        await this.remove(folder, project, parent.path, undefined);
        removed.push(folder.branch ?? folder.name);
      } else {
        left.push(`${folder.branch ?? folder.name} (${folder.path}): ${!merged ? "not in your branch yet" : !clean ? "has uncommitted changes" : "its helper is working"}`);
      }
    }
    if (removed.length === 0 && left.length === 0) return "No kept parts to tidy.";
    return [
      removed.length > 0 ? `Removed ${removed.join(", ")}: their work is in your branch.` : "",
      left.length > 0 ? `Kept, because they hold work your branch does not have yet:\n${left.map((l) => `- ${l}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  exists(folderId: string): boolean {
    try {
      this.deps.folders.requireFolder(folderId);
      return true;
    } catch {
      return false;
    }
  }

  private chatsIn(folderId: string): SessionRecord[] {
    return this.deps.sessions.all().filter((s) => s.folderId === folderId);
  }
}

import type { Project, Workspace } from "@zomfy/protocol";
import { currentBranch, git, GitError } from "./git-cli.ts";
import { gitPush } from "./git-remote-sync.ts";
import type { HostingContext, HostingProvider } from "./hosting-provider.ts";
import { OWN, repoMain } from "./repo-layout.ts";

// A chat's worktree comes home when its work is done, the way the project says: merged into the
// main checkout (then the chat moves there and the worktree and branch go), or pushed as a pull
// request (the worktree stays for follow-ups). It never discards work or rewrites history: anything
// that would is left to the person, and every refusal says what to do instead.

export interface FinishDeps {
  requireWorkspace(workspaceId: string): { workspace: Workspace; project: Project };
  primaryOf(projectId: string): Workspace | undefined;
  hosting(cwd: string): Promise<{ ctx: HostingContext; provider: HostingProvider }>;
}

export type FinishResult =
  | { kind: "merged"; message: string; workspaceId: string; primaryId: string }
  | { kind: "pull-request"; message: string };

async function dirty(path: string): Promise<boolean> {
  return (await git(path, ["status", "--porcelain"])).trim().length > 0;
}

export async function finishWorktree(deps: FinishDeps, workspaceId: string | null, title?: string): Promise<FinishResult> {
  if (!workspaceId) throw new Error("This chat has no worktree to finish.");
  const { workspace, project } = deps.requireWorkspace(workspaceId);
  if (workspace.layout) return finishLayout(deps, workspace, project, title);
  if (project.kind !== "git" || workspace.isPrimary || !workspace.branch) {
    throw new Error("This chat works in the main checkout, not a worktree of its own; there is nothing to finish.");
  }
  const primary = deps.primaryOf(project.id);
  if (!primary?.branch) throw new Error("The project's main checkout is not on a branch, so nothing can be merged into it.");
  const branch = workspace.branch;
  const base = primary.branch;
  if (await dirty(workspace.path)) {
    throw new Error("Your worktree has uncommitted changes. Commit what belongs to the work; to throw any away, ask the person (forward_to_person) first.");
  }
  const ahead = Number(await git(primary.path, ["rev-list", "--count", `${base}..${branch}`]));

  if ((project.finishWith ?? "merge") === "pull-request") {
    if (ahead === 0) throw new Error(`${branch} has no commits that ${base} lacks, so there is nothing to open a pull request for.`);
    await gitPush(workspace.path);
    const { ctx, provider } = await deps.hosting(workspace.path);
    const subject = (await git(workspace.path, ["log", "-1", "--format=%s"])).trim();
    const log = (await git(workspace.path, ["log", "--format=- %s", `${base}..${branch}`])).trim();
    const url = await provider.createReview(ctx, { title: title?.trim() || subject, body: log, base, head: branch, draft: false });
    return { kind: "pull-request", message: `Pushed ${branch} and opened a pull request into ${base}: ${url}. The worktree stays for follow-ups.` };
  }

  if (ahead > 0) {
    if (await dirty(primary.path)) {
      throw new Error(`The main checkout (${primary.path}) has uncommitted changes, so ${branch} cannot be merged into it now. Tell the person; do not touch them.`);
    }
    try {
      await git(primary.path, ["merge", "--no-ff", "--no-edit", branch], { timeoutMs: 120_000 });
    } catch (error) {
      const conflicted = await git(primary.path, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { quiet: true }).then(() => true, () => false);
      if (conflicted) {
        await git(primary.path, ["merge", "--abort"], { quiet: true }).catch(() => undefined);
        throw new Error(`${branch} conflicts with ${base}; nothing was changed. In your worktree, run git merge ${base} (or rebase onto it), resolve the conflicts, commit, and call finish_worktree again.`);
      }
      throw new Error(`git refused the merge (nothing was changed): ${error instanceof GitError ? error.stderr.trim() : String(error)}`);
    }
  }
  const merged = ahead > 0 ? `Merged ${branch} into ${base}` : `${branch} had nothing ${base} lacks`;
  return {
    kind: "merged",
    message: `${merged}. When this turn ends, this chat moves to the main checkout and the worktree and its branch are removed. End your turn now with a short summary.`,
    workspaceId: workspace.id,
    primaryId: primary.id,
  };
}

/**
 * docs/specs/multi-repo-projects.md: every repository on the thread's branch is finished on its own,
 * into its main checkout's branch. All checks run before the first merge; a conflict after another
 * repository merged says which did, and calling again finishes the rest.
 */
async function finishLayout(deps: FinishDeps, workspace: Workspace, project: Project, title?: string): Promise<FinishResult> {
  const primary = deps.primaryOf(project.id);
  if (!primary) throw new Error("The project has no main checkout to move this chat to.");
  const repos = workspace.layout!.repos.filter((r) => r.mode === "worktree" && r.branch);
  const name = (path: string) => (path === OWN ? project.name : path);
  const plans: { repo: string; folder: string; main: string; branch: string; base: string; ahead: number }[] = [];
  for (const repo of repos) {
    if (await dirty(repo.folder)) {
      throw new Error(`${name(repo.path)} (${repo.folder}) has uncommitted changes. Commit what belongs to the work; to throw any away, ask the person (forward_to_person) first.`);
    }
    const main = repoMain(project, repo.path);
    const base = await currentBranch(main);
    if (!base) throw new Error(`The main checkout of ${name(repo.path)} (${main}) is not on a branch, so nothing can be merged into it.`);
    const ahead = Number(await git(main, ["rev-list", "--count", `${base}..${repo.branch}`]));
    plans.push({ repo: name(repo.path), folder: repo.folder, main, branch: repo.branch!, base, ahead });
  }
  const changed = plans.filter((p) => p.ahead > 0);

  if ((project.finishWith ?? "merge") === "pull-request") {
    if (changed.length === 0) throw new Error("No repository of this thread has commits its main checkout lacks, so there is nothing to open a pull request for.");
    const opened: string[] = [];
    for (const plan of changed) {
      await gitPush(plan.folder);
      const { ctx, provider } = await deps.hosting(plan.folder);
      const subject = (await git(plan.folder, ["log", "-1", "--format=%s"])).trim();
      const log = (await git(plan.folder, ["log", "--format=- %s", `${plan.base}..${plan.branch}`])).trim();
      const url = await provider.createReview(ctx, { title: title?.trim() || subject, body: log, base: plan.base, head: plan.branch, draft: false });
      opened.push(`${plan.repo}: ${url}`);
    }
    return { kind: "pull-request", message: `Pushed and opened pull requests: ${opened.join("; ")}. The worktree stays for follow-ups.` };
  }

  for (const plan of changed) {
    if (await dirty(plan.main)) {
      throw new Error(`The main checkout of ${plan.repo} (${plan.main}) has uncommitted changes, so ${plan.branch} cannot be merged into it now. Nothing was merged. Tell the person; do not touch them.`);
    }
  }
  const merged: string[] = [];
  for (const plan of changed) {
    try {
      await git(plan.main, ["merge", "--no-ff", "--no-edit", plan.branch], { timeoutMs: 120_000 });
      merged.push(`${plan.repo} (${plan.branch} into ${plan.base})`);
    } catch (error) {
      const conflicted = await git(plan.main, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { quiet: true }).then(() => true, () => false);
      if (conflicted) await git(plan.main, ["merge", "--abort"], { quiet: true }).catch(() => undefined);
      const done = merged.length ? `Merged ${merged.join(", ")}; ` : "Nothing was merged; ";
      const why = conflicted
        ? `${plan.branch} conflicts with ${plan.base} in ${plan.repo}. In ${plan.folder}, run git merge ${plan.base}, resolve the conflicts, commit, and call finish_worktree again.`
        : `git refused the merge in ${plan.repo}: ${error instanceof GitError ? error.stderr.trim() : String(error)}`;
      throw new Error(done + why);
    }
  }
  const summary = merged.length ? `Merged ${merged.join(", ")}` : "No repository had commits its main checkout lacks";
  return {
    kind: "merged",
    message: `${summary}. When this turn ends, this chat moves to the main checkout and this thread's folder, its links and its branches are removed. End your turn now with a short summary.`,
    workspaceId: workspace.id,
    primaryId: primary.id,
  };
}

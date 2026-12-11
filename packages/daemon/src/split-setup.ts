import type { Folder, Project, SplitApprovalFacts } from "@zomfy/protocol";
import { hasRepos } from "./repo-layout.ts";
import { initialBranch, largeFilesIn, makeRepository, repositoryRefusal, type MadeRepository } from "./split-repository.ts";
import { planSplit, readSplitRequest, type SplitPlan, type SplitRequest } from "./split-work.ts";

// What split_work does before its parts start, in any folder of a project (docs/specs/split-work.md):
// a git project's folder (main checkout or worktree) is planned at once; a folder that is not a git
// repository yet is checked and previewed for the person's approval, and made one only once they agree.

type RequireFolder = (folderId: string) => { folder: Folder; project: Project };

/** A split checked and ready for the person's approval. */
export interface PreparedSplit {
  request: SplitRequest;
  parent: Folder;
  project: Project;
  /** What the approval card shows besides the parts. */
  facts: SplitApprovalFacts;
  /** Ready to run; null while the folder has still to become a git repository. */
  plan: SplitPlan | null;
}

/** Everything that can be refused before the person is asked; throws with what to do instead. */
export async function prepareSplit(requireFolder: RequireFolder, folderId: string | null, args: Record<string, unknown>): Promise<PreparedSplit> {
  const request = readSplitRequest(args);
  if (!folderId) throw new Error("This chat has no project folder to split work in.");
  const { folder, project } = requireFolder(folderId);
  if (hasRepos(project)) throw new Error("split_work does not work yet in a project with several repositories; do the work in this chat.");
  if (project.kind === "git") {
    const plan = await planSplit({ requireFolder }, folderId, args);
    return { request, parent: folder, project, facts: { mergeInto: plan.parent.branch! }, plan };
  }
  const refusal = await repositoryRefusal(folder.path);
  if (refusal) throw new Error(refusal);
  const facts = { mergeInto: await initialBranch(folder.path), newRepository: { leftOut: await largeFilesIn(folder.path) } };
  return { request, parent: folder, project, facts, plan: null };
}

/**
 * The plan to run. A folder that is not a git repository yet is made one first and becomes a git
 * project in Zomfy (`becomeGit`); the line returned tells the chat what that did, for its report.
 */
export async function readyPlan(
  prepared: PreparedSplit,
  deps: { requireFolder(folderId: string): { folder: Folder; project: Project }; becomeGit(projectId: string): Promise<unknown> },
  args: Record<string, unknown>,
): Promise<{ plan: SplitPlan; note: string | null }> {
  if (prepared.plan) return { plan: prepared.plan, note: null };
  const made = await makeRepository(prepared.parent.path);
  await deps.becomeGit(prepared.project.id);
  const plan = await planSplit({ requireFolder: (id) => deps.requireFolder(id) }, prepared.parent.id, args);
  return { plan, note: madeNote(prepared.parent.path, made) };
}

/** What making the folder a repository did, as the report's first lines. */
export function madeNote(path: string, made: MadeRepository): string {
  return [
    `Zomfy made ${path} a git repository on branch ${made.branch}, with a first commit of its files, before splitting.`,
    made.wroteIgnore ? "It wrote a .gitignore that leaves out secrets (.env*), dependencies, environments and build outputs; tell the person, and change it if the project needs something else." : "",
    made.leftOut.length > 0 ? `Files over 50 MB were left out and added to the .gitignore: ${made.leftOut.join(", ")}.` : "",
    made.localIdentity ? "No git identity was set on this computer, so the repository got a local one (Zomfy, zomfy@localhost); its commits carry that name until the person sets their own." : "",
    "The project is a git project in Zomfy now; its new threads still start in this folder.",
  ]
    .filter(Boolean)
    .join(" ");
}

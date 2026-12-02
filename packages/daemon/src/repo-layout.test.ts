import { afterAll, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Project } from "@zomfy/protocol";
import { git } from "./git-cli.ts";
import { WorkspaceManager } from "./workspace-manager.ts";
import { findNestedRepos, layoutPrompt, layoutRootOf, makeLink, normalizeRepoPath, planLayout, unlinkLinksUnder } from "./repo-layout.ts";
import { removeTree } from "./safe-remove.ts";
import { finishWorktree } from "./worktree-finish.ts";
import { layoutAwareHooks } from "./project-hooks.ts";
import { WorktreeClaims } from "./worktree-claims.ts";
import { guardedUse } from "./step-path-guard.ts";

// docs/specs/multi-repo-projects.md, with temp repositories only: never the person's own repos,
// ~/.zomfy or ~/zomfy. The layout is the real case's: an outer repository ignoring two nested ones.

setDefaultTimeout(60_000);

let root: string;
let outer: string;
let inner: string;
let legacy: string;
let worktrees: string;

async function repo(path: string, files: Record<string, string>): Promise<void> {
  await mkdir(path, { recursive: true });
  await git(path, ["init", "-b", "main"]);
  for (const [k, v] of [["user.name", "t"], ["user.email", "t@example.com"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) await git(path, ["config", k!, v!]);
  for (const [file, text] of Object.entries(files)) {
    await mkdir(join(path, file, ".."), { recursive: true });
    await writeFile(join(path, file), text);
  }
  await git(path, ["add", "-A"]);
  await git(path, ["commit", "-m", "start"]);
}

async function commit(cwd: string, file: string, text: string): Promise<void> {
  await writeFile(join(cwd, file), text);
  await git(cwd, ["add", file]);
  await git(cwd, ["commit", "-m", `edit ${file}`]);
}

const isLink = (path: string) => lstat(path).then((s) => s.isSymbolicLink(), () => false);

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "repo-layout-")));
  outer = join(root, "kageyama");
  inner = join(outer, "lambda-migration");
  legacy = join(outer, "cloudbizsystem");
  worktrees = join(root, "worktrees");
  await repo(outer, { ".gitignore": "lambda-migration/\ncloudbizsystem/\n", "README.md": "outer\n" });
  await repo(inner, { "tools/legacy-dir.sh": 'echo "$(dirname "$0")/../../cloudbizsystem"\n', "app.txt": "one\n" });
  await repo(legacy, { "legacy.txt": "keep me\n" });
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A manager with its own state file, and a project whose worktrees go under the test's folder. */
async function managerWith(path: string, patch: Parameters<WorkspaceManager["updateProject"]>[1] = {}) {
  const manager = new WorkspaceManager(join(root, `state-${crypto.randomUUID()}.json`));
  const added = await manager.addProject(path);
  const project = await manager.updateProject(added.id, { worktreeRoot: worktrees, ...patch });
  return { manager, project };
}

describe("planning a layout", () => {
  const project: Project = {
    id: "p",
    name: "kageyama",
    path: "/x/kageyama",
    kind: "git",
    repos: [
      { path: "lambda-migration", kind: "git" },
      { path: "cloudbizsystem", kind: "git" },
    ],
  };

  test("the start repository is a worktree, its holder a checkout, the rest links", () => {
    const plan = planLayout(project, "lambda-migration");
    expect(plan.map((r) => [r.path, r.place, r.mode])).toEqual([
      [".", "", "checkout"],
      ["lambda-migration", "lambda-migration", "worktree"],
      ["cloudbizsystem", "cloudbizsystem", "link"],
    ]);
  });

  test("starting in the project's own folder links every nested repository", () => {
    expect(planLayout(project, ".").map((r) => r.mode)).toEqual(["worktree", "link", "link"]);
  });

  test("named repositories are worktrees from the start", () => {
    expect(planLayout(project, "lambda-migration", ["cloudbizsystem"]).map((r) => r.mode)).toEqual(["checkout", "worktree", "worktree"]);
  });

  test("a repository that climbs moves the layout root up", () => {
    const climbing: Project = { id: "q", name: "lambda-migration", path: "/x/kageyama/lambda-migration", kind: "git", repos: [{ path: "../cloudbizsystem", kind: "git" }] };
    expect(layoutRootOf(climbing).replace(/\\/g, "/")).toMatch(/\/x\/kageyama$/);
    expect(planLayout(climbing, ".").map((r) => [r.place, r.mode])).toEqual([
      ["lambda-migration", "worktree"],
      ["cloudbizsystem", "link"],
    ]);
  });

  test("paths are normalised", () => {
    expect(normalizeRepoPath("./a\\b/")).toBe("a/b");
    expect(normalizeRepoPath("")).toBe(".");
    expect(normalizeRepoPath("a/../../b")).toBe("../b");
  });

  test("a non-git start is refused", () => {
    const withFolder: Project = { ...project, repos: [{ path: "docs", kind: "folder" }] };
    expect(() => planLayout(withFolder, "docs")).toThrow(/not a git repository/);
  });
});

describe("finding nested repositories", () => {
  test("finds the two nested repositories, not worktrees", async () => {
    expect(await findNestedRepos(outer)).toEqual(["cloudbizsystem", "lambda-migration"]);
  });
});

describe("a thread's folder in a project with repositories", () => {
  test("mirrors the layout: worktree at its place on a branch, holder checked out, the rest linked", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "fix login", branchName: "t/fix-login" });
    const layout = workspace.layout!;
    expect(layout.root).toBe(join(worktrees, "kageyama", "fix-login"));
    expect(workspace.path).toBe(join(layout.root, "lambda-migration"));
    expect(workspace.branch).toBe("t/fix-login");
    expect(layout.repos.map((r) => [r.path, r.mode, r.branch])).toEqual([
      [".", "checkout", null],
      ["lambda-migration", "worktree", "t/fix-login"],
      ["cloudbizsystem", "link", null],
    ]);
    // The outer repository's files, the nested worktree on its branch, the link to the main checkout.
    expect(await readFile(join(layout.root, "README.md"), "utf8")).toBe("outer\n");
    expect(await git(workspace.path, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe("t/fix-login");
    expect(await isLink(join(layout.root, "cloudbizsystem"))).toBe(true);
    // ../cloudbizsystem resolves from the agent's folder.
    expect(await readFile(join(workspace.path, "..", "cloudbizsystem", "legacy.txt"), "utf8")).toBe("keep me\n");
    // The outer checkout does not see its nested repositories as changes.
    expect(await git(layout.root, ["status", "--porcelain"])).toBe("");
    expect(layoutPrompt(project, workspace)).toContain('claim_worktree with repo "cloudbizsystem"');

    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
    expect(existsSync(layout.root)).toBe(false);
    // Every main checkout and its files are still there.
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
    expect(await readFile(join(inner, "app.txt"), "utf8")).toBe("one\n");
    expect(await readFile(join(outer, "README.md"), "utf8")).toBe("outer\n");
    expect(await git(inner, ["branch", "--list", "t/fix-login"])).toBe("");
    expect(await git(legacy, ["status", "--porcelain"])).toBe("");
  });

  test("a repository that climbs: the layout root is a plain folder", async () => {
    const { manager, project } = await managerWith(inner, { repos: [{ path: "../cloudbizsystem", kind: "git" }] });
    expect(project.repos).toEqual([{ path: "../cloudbizsystem", kind: "git" }]);
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "climb", branchName: "t/climb" });
    const layout = workspace.layout!;
    expect(workspace.path).toBe(join(layout.root, "lambda-migration"));
    expect(existsSync(join(layout.root, ".git"))).toBe(false);
    expect(await readFile(join(workspace.path, "..", "cloudbizsystem", "legacy.txt"), "utf8")).toBe("keep me\n");
    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
    expect(existsSync(layout.root)).toBe(false);
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });

  test("changes in a worktree stop the removal before anything goes, links included", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "dirty", branchName: "t/dirty" });
    await writeFile(join(workspace.path, "new.txt"), "work\n");
    await expect(manager.removeWorkspace({ workspaceId: workspace.id })).rejects.toThrow(/modified or untracked/);
    expect(await isLink(join(workspace.layout!.root, "cloudbizsystem"))).toBe(true);
    await manager.removeWorkspace({ workspaceId: workspace.id, force: true, deleteBranch: true });
    expect(existsSync(workspace.layout!.root)).toBe(false);
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });

  test("claiming a linked repository puts a worktree on the thread's branch in its place", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "claim", branchName: "t/claim" });
    const place = join(workspace.layout!.root, "cloudbizsystem");
    const { repo } = await manager.claimRepo(workspace.id, "cloudbizsystem");
    expect(repo).toMatchObject({ mode: "worktree", branch: "t/claim", folder: place });
    expect(await isLink(place)).toBe(false);
    expect(await git(place, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe("t/claim");
    // The holder checkout switches to a branch in place.
    const outerClaim = await manager.claimRepo(workspace.id, ".");
    expect(outerClaim.repo).toMatchObject({ mode: "worktree", branch: "t/claim" });
    expect(await git(workspace.layout!.root, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe("t/claim");
    // The main checkout is untouched.
    expect(await git(legacy, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe("main");
    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
    expect(existsSync(workspace.layout!.root)).toBe(false);
    expect(await git(legacy, ["branch", "--list", "t/claim"])).toBe("");
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });

  test("finishing with one repository changed merges that one and leaves the others alone", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "finish", branchName: "t/finish", repos: ["cloudbizsystem"] });
    expect(workspace.layout!.repos.find((r) => r.path === "cloudbizsystem")?.mode).toBe("worktree");
    const legacyHead = await git(legacy, ["rev-parse", "HEAD"]);
    await commit(workspace.path, "app.txt", "two\n");
    const primary = (await manager.snapshot()).workspaces.find((w) => w.projectId === project.id && w.isPrimary)!;
    const done = await finishWorktree(
      { requireWorkspace: (id) => manager.requireWorkspace(id), primaryOf: () => primary, hosting: () => Promise.reject(new Error("no remote")) },
      workspace.id,
    );
    expect(done.kind).toBe("merged");
    expect(done.message).toContain("lambda-migration (t/finish into main)");
    expect(await readFile(join(inner, "app.txt"), "utf8")).toBe("two\n");
    expect(await git(legacy, ["rev-parse", "HEAD"])).toBe(legacyHead);
    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
    expect(await git(inner, ["branch", "--list", "t/finish"])).toBe("");
    expect(await git(legacy, ["branch", "--list", "t/finish"])).toBe("");
  });

  test("an uncommitted repository stops finishing before any merge", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "half", branchName: "t/half", repos: ["cloudbizsystem"] });
    await commit(workspace.path, "app.txt", "three\n");
    await writeFile(join(workspace.layout!.root, "cloudbizsystem", "legacy.txt"), "edited\n");
    const before = await git(inner, ["rev-parse", "HEAD"]);
    const primary = (await manager.snapshot()).workspaces.find((w) => w.projectId === project.id && w.isPrimary)!;
    await expect(
      finishWorktree({ requireWorkspace: (id) => manager.requireWorkspace(id), primaryOf: () => primary, hosting: () => Promise.reject(new Error("no")) }, workspace.id),
    ).rejects.toThrow(/cloudbizsystem .* uncommitted/);
    expect(await git(inner, ["rev-parse", "HEAD"])).toBe(before);
    await manager.removeWorkspace({ workspaceId: workspace.id, force: true, deleteBranch: true });
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });
});

describe("removing a folder that holds links", () => {
  test("the sweep takes links away as links before the folder is deleted", async () => {
    const left = join(root, "leftover");
    await mkdir(join(left, "deep"), { recursive: true });
    await writeFile(join(left, "deep", "x.txt"), "x\n");
    await makeLink(legacy, join(left, "deep", "cloudbizsystem"));
    await makeLink(inner, join(left, "lambda"));
    const removed = await unlinkLinksUnder(left);
    expect(removed.length).toBe(2);
    await removeTree(left);
    expect(existsSync(left)).toBe(false);
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
    expect(existsSync(join(inner, "app.txt"))).toBe(true);
  });

  test("removeTree alone keeps a junction's target", async () => {
    const left = join(root, "leftover-2");
    await mkdir(left, { recursive: true });
    await makeLink(legacy, join(left, "cloudbizsystem"));
    await removeTree(left);
    expect(existsSync(left)).toBe(false);
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });
});

describe("projects from before", () => {
  test("a saved project without repositories still makes a plain worktree", async () => {
    const statePath = join(root, "old-state.json");
    const plain = join(root, "plain");
    await repo(plain, { "a.txt": "a\n" });
    const old = {
      projects: [{ id: "old", name: "plain", path: plain, kind: "git", worktreeRoot: worktrees }],
      workspaces: [{ id: "old-main", projectId: "old", name: "plain", path: plain, branch: "main", isPrimary: true, createdAt: 1 }],
      projectGroups: [],
      floatingCwd: "",
    };
    await writeFile(statePath, JSON.stringify(old));
    const manager = new WorkspaceManager(statePath);
    await manager.load();
    const project = (await manager.snapshot()).projects[0]!;
    expect(project.repos).toBeUndefined();
    const workspace = await manager.createWorkspace({ projectId: "old", name: "same", branchName: "t/same" });
    expect(workspace.layout).toBeUndefined();
    expect(workspace.path).toBe(join(worktrees, "plain", "same"));
    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
    expect(existsSync(workspace.path)).toBe(false);
  });

  test("Project Settings' repositories are checked, and none makes it a one-repository project again", async () => {
    const { manager, project } = await managerWith(outer);
    await expect(manager.updateProject(project.id, { repos: [{ path: "nope", kind: "git" }] })).rejects.toThrow(/not a folder/);
    await expect(manager.updateProject(project.id, { repos: [{ path: ".", kind: "git" }] })).rejects.toThrow(/always one of its repositories/);
    const withRepos = await manager.updateProject(project.id, { repos: [{ path: "lambda-migration\\", kind: "folder" }], startRepo: "lambda-migration" });
    expect(withRepos.repos).toEqual([{ path: "lambda-migration", kind: "git" }]);
    expect(withRepos.startRepo).toBe("lambda-migration");
    const back = await manager.updateProject(project.id, { repos: null });
    expect(back.repos).toBeUndefined();
    expect(back.startRepo).toBeUndefined();
  });
});

describe("hooks and guards in a thread's folder", () => {
  test("each worktree repository runs its own setup there; links run nothing", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git", setup: "echo lambda> setup-ran.txt" }, { path: "cloudbizsystem", kind: "git", setup: "echo legacy> setup-ran.txt" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "setup", branchName: "t/setup" });
    const hooks = layoutAwareHooks((path) => manager.workspaceAt(path));
    expect(await hooks.hasSetup(project, workspace.path)).toBe(true);
    expect(await hooks.runSetupHook(project, workspace.path)).toBeNull();
    expect((await readFile(join(workspace.path, "setup-ran.txt"), "utf8")).trim()).toBe("lambda");
    expect(existsSync(join(legacy, "setup-ran.txt"))).toBe(false);
    await manager.removeWorkspace({ workspaceId: workspace.id, force: true, deleteBranch: true });
    expect(await readFile(join(legacy, "legacy.txt"), "utf8")).toBe("keep me\n");
  });

  test("writing through a link is refused; the own worktree is not", async () => {
    const { manager, project } = await managerWith(outer, {
      repos: [{ path: "lambda-migration", kind: "git" }, { path: "cloudbizsystem", kind: "git" }],
      startRepo: "lambda-migration",
    });
    const workspace = await manager.createWorkspace({ projectId: project.id, name: "guard", branchName: "t/guard" });
    const claims = new WorktreeClaims({ projectWorkspaces: () => manager.projectWorkspaces(), chatsIn: () => [] });
    const guards = claims.guards("s", workspace.id);
    const edit = (path: string) => guardedUse(guards, "Write", { file_path: path }, workspace.path);
    expect(edit("../cloudbizsystem/legacy.txt")).toContain("read-only link");
    expect(edit(join(legacy, "legacy.txt"))).not.toBeNull();
    expect(edit("app.txt")).toBeNull();
    expect(claims.prompt(workspace.id)).toContain("mirrors their layout");
    await manager.removeWorkspace({ workspaceId: workspace.id, deleteBranch: true });
  });
});

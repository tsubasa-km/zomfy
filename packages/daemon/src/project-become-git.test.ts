import { afterAll, beforeAll, describe, expect, test, setDefaultTimeout } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git-cli.ts";
import { ProjectRegistry } from "./project-registry";

// Real git on Windows takes seconds; bun 1.4 resets the preload's default for each file.
setDefaultTimeout(30_000);

// A folder project whose folder split_work made a git repository becomes a git project whose new
// threads stay in its main checkout (docs/specs/split-work.md). Temporary folders only.

let root: string;
let registry: ProjectRegistry;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "become-git-")));
  // Its own state file: never the person's ~/.zomfy/state.json.
  registry = new ProjectRegistry(join(root, "home", "state.json"));
  await mkdir(join(root, "home"), { recursive: true });
  await mkdir(join(root, "plain"));
}, 30_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
}, 30_000);

describe("a folder project becoming git", () => {
  test("refuses while the folder is not a repository, then becomes a git project on its branch", async () => {
    const project = await registry.addProject(join(root, "plain"));
    expect(project.kind).toBe("folder");
    await expect(registry.becomeGit(project.id)).rejects.toThrow("is not a git repository");
    await git(join(root, "plain"), ["init", "-q", "-b", "trunk"]);
    const became = await registry.becomeGit(project.id);
    expect(became.kind).toBe("git");
    expect(became.newThreadWorktrees).toBe(false);
    const primary = (await registry.snapshot()).folders.find((f) => f.projectId === project.id && f.isPrimary);
    expect(primary?.branch).toBe("trunk");
  });

  test("the person can turn worktrees for new threads back on", async () => {
    const [project] = (await registry.snapshot()).projects;
    expect((await registry.updateProject(project!.id, { newThreadWorktrees: true })).newThreadWorktrees).toBeUndefined();
    expect((await registry.updateProject(project!.id, { newThreadWorktrees: false })).newThreadWorktrees).toBe(false);
  });
});

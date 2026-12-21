import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectRegistry } from "./project-registry";

// The Master's home and a former bot's home are places of no project (docs/specs/master/overview.md): a folder the registry holds
// with `projectId: null`, and a home that was a project before stops being one with its workspace kept.

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "places-")));
  roots.push(root);
  // Its own state file: never the person's ~/.zomfy/state.json.
  const registry = new ProjectRegistry(join(root, "home", "state.json"));
  const home = join(root, "bots", "reviewer");
  await mkdir(home, { recursive: true });
  return { root, registry, home };
}

describe("places of no project", () => {
  test("a folder added as a place is a workspace with no project, and adds none", async () => {
    const { registry, home } = await setup();
    const place = await registry.folderAtPath(home, false);
    expect(place).toMatchObject({ projectId: null, path: home, name: "reviewer", isPrimary: false });
    expect(place.scratch).toBeUndefined();
    const state = await registry.snapshot();
    expect(state.projects).toEqual([]);
    expect(state.folders.some((w) => w.id === place.id)).toBe(true);
    // Asked again, the same place comes back.
    expect((await registry.folderAtPath(home, false)).id).toBe(place.id);
  });

  test("a folder that is a project already stays the project's workspace", async () => {
    const { registry, home } = await setup();
    const project = await registry.addProject(home);
    expect((await registry.folderAtPath(home, false)).projectId).toBe(project.id);
  });

  test("a project that is only one folder leaves it as a place, keeping the workspace's id", async () => {
    const { root, registry, home } = await setup();
    const kept = await registry.addProject(join(root, "bots"));
    await registry.addProject(home);
    const before = (await registry.snapshot()).folders.find((w) => w.path === home)!;
    const left = await registry.leaveProject(before.id);
    expect(left).toMatchObject({ id: before.id, projectId: null, isPrimary: false, path: home });
    const state = await registry.snapshot();
    expect(state.projects.map((p) => p.id)).toEqual([kept.id]);
    // Saved: a registry reading the same state sees the place.
    const reread = new ProjectRegistry(join(root, "home", "state.json"));
    await reread.load();
    expect((await reread.snapshot()).folders.find((w) => w.id === before.id)?.projectId).toBeNull();
  });

  test("a folder in no project, or none at all, is refused", async () => {
    const { registry, home } = await setup();
    const place = await registry.folderAtPath(home, false);
    await expect(registry.leaveProject(place.id)).rejects.toThrow("is not in a project");
    await expect(registry.leaveProject("nope")).rejects.toThrow("is not in a project");
  });
});

// One seeded project's folder for a preview (scripts/seed-preview.ts): a git repository with a commit.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Git accepts `path` as the top of a work tree: a `.git` folder alone is not enough. */
export function isWorkTree(path: string): boolean {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: path, encoding: "utf8", windowsHide: true });
  if (result.status !== 0) return false;
  // Real paths on both sides: Windows reaches a temp folder through a short 8.3 name (RUNNER~1) that git
  // reports in full.
  const norm = (p: string) => {
    const real = realpathSync.native(resolve(p));
    return process.platform === "win32" ? real.toLowerCase() : real;
  };
  return norm(result.stdout.trim()) === norm(path);
}

/**
 * Makes `path` a seeded repository, or keeps the one already there. A `.git` git no longer accepts is
 * made again: the OS's temp cleanup deletes a preview's older files but leaves git's read-only
 * objects, which leaves a `.git` of `objects/` only, and the folder is no repository any more.
 */
export async function gitRepo(path: string, name: string): Promise<void> {
  await mkdir(join(path, "src"), { recursive: true });
  // A long file for file tabs, in a repository seeded before it existed too.
  await writeFile(join(path, "src", "routes.ts"), Array.from({ length: 1500 }, (_, i) => `export const route${i} = { path: "/${name}/${i}", load: () => import("./pages/page${i % 40}") }\n`).join(""));
  if (isWorkTree(path)) return;
  await rm(join(path, ".git"), { recursive: true, force: true });
  await writeFile(join(path, "README.md"), `# ${name}\n\nA seeded project for trying Zomfy in a preview.\n`);
  await writeFile(join(path, "src", "index.ts"), `export const name = ${JSON.stringify(name)}\n`);
  const git = (...args: string[]) => spawnSync("git", ["-c", "user.name=zomfy", "-c", "user.email=zomfy@localhost", ...args], { cwd: path, stdio: "ignore", windowsHide: true });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "Initial commit");
}

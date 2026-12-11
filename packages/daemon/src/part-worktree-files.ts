import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { git } from "./git-cli.ts";
import { log } from "./log.ts";

// Files git ignores that a split_work part's new worktree still needs from the chat's folder: the
// person's own permission rules for it (`.claude/settings.local.json`), so a helper is not asked again
// for what they already allowed there, and the folder's `.env*` files, without which the part may not
// run (docs/specs/split-work.md). Only files git ignores: one it would see would make every part look
// unfinished.

/** Copies the ignored files the part needs from the chat's folder `from` to the part's worktree `to`. */
export async function copyIgnoredFiles(repo: string, from: string, to: string): Promise<void> {
  const envs = (await readdir(from, { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile() && e.name.startsWith(".env")).map((e) => e.name);
  for (const file of [".claude/settings.local.json", ...envs]) await copyIfIgnored(repo, from, to, file);
}

async function copyIfIgnored(repo: string, from: string, to: string, file: string): Promise<void> {
  const source = join(from, file);
  const target = join(to, file);
  if (!existsSync(source) || existsSync(target)) return;
  const ignored = await git(repo, ["check-ignore", "-q", "--", file], { quiet: true }).then(
    () => true,
    () => false,
  );
  if (!ignored) return;
  try {
    await mkdir(dirname(target), { recursive: true });
    await copyFile(source, target);
  } catch (error) {
    log(`could not copy ${source}: ${String(error)}`);
  }
}

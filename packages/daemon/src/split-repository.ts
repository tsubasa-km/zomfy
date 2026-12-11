import { existsSync } from "node:fs";
import { appendFile, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { currentBranch, git, GitError } from "./git-cli.ts";
import { sameFolder } from "./folder-paths.ts";

// split_work in a folder that is not a git repository yet (docs/specs/split-work.md): what keeps
// Zomfy from making it one, what making it one leaves out (for the approval card), and making it
// one. Each step checks first whether it is done already, so a split cut short by a restart midway
// is picked up by the next split.

/** Files over this size are left out of the repository. */
export const LEFT_OUT_BYTES = 50 * 1024 * 1024;

const IGNORE_HEADER = "# Written by Zomfy when it made this folder a git repository; change it as you like.";
const LEFT_OUT_HEADING = "# Left out by Zomfy: over 50 MB, too large for git.";

/** Folders the new .gitignore leaves out, also skipped when looking for large files before it exists. */
const IGNORED_FOLDERS = [
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  ".nuxt",
  ".turbo",
  "coverage",
];

const GITIGNORE = [
  IGNORE_HEADER,
  "",
  "# Secrets",
  ".env*",
  "!.env.example",
  "*.pem",
  "*.key",
  "",
  "# Dependencies, environments and caches",
  ...IGNORED_FOLDERS.slice(0, 6).map((f) => `${f}/`),
  "*.pyc",
  "*.egg-info/",
  "",
  "# Build outputs",
  ...IGNORED_FOLDERS.slice(6).map((f) => `${f}/`),
  "",
  "# Logs and system files",
  "*.log",
  ".DS_Store",
  "Thumbs.db",
  "",
].join("\n");

/** How deep to look for repositories inside the folder. */
const REPO_SEARCH_DEPTH = 4;

/** Why Zomfy will not make `path` a git repository, or null when it may. */
export async function repositoryRefusal(path: string): Promise<string | null> {
  const installed = await git(path, ["--version"], { quiet: true }).then(() => true, () => false);
  if (!installed) return "git is not installed on this computer, so this folder cannot become a git repository and split_work cannot run here.";
  const real = await realpath(path).catch(() => path);
  if (sameFolder(real, homedir()) || sameFolder(real, dirname(real))) {
    return `${path} is a home folder or the root of a drive; split_work does not make it a git repository. Move the work into a project folder of its own.`;
  }
  const top = await git(path, ["rev-parse", "--show-toplevel"], { quiet: true }).catch(() => null);
  if (top && !sameFolder(top, real)) {
    return `${path} is inside the git repository ${top}; split_work does not make a repository inside another. Add ${top} as the project instead.`;
  }
  const nested = await repositoriesInside(path, REPO_SEARCH_DEPTH);
  if (nested.length > 0) {
    return `${path} holds git repositories of its own (${nested.slice(0, 5).join(", ")}${nested.length > 5 ? ", ..." : ""}); split_work does not make a repository around them. Split the work in one of them, added as a project of its own.`;
  }
  return null;
}

/** Folders below `path` (not `path` itself) that are git repositories, as relative paths. */
async function repositoriesInside(path: string, depth: number, root = path): Promise<string[]> {
  if (depth === 0) return [];
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === ".git" || IGNORED_FOLDERS.includes(entry.name)) continue;
    const child = join(path, entry.name);
    if (existsSync(join(child, ".git"))) found.push(relative(root, child).replaceAll("\\", "/"));
    else found.push(...(await repositoriesInside(child, depth - 1, root)));
  }
  return found;
}

/** The branch a new repository starts on: the person's init.defaultBranch, else main. */
export async function initialBranch(path: string): Promise<string> {
  const configured = await git(path, ["config", "--get", "init.defaultBranch"], { quiet: true }).catch(() => "");
  return configured.trim() || "main";
}

/**
 * Files in `path` over `limit` bytes, as relative paths: what making it a repository would leave
 * out. Looked for before the repository exists, skipping the folders the new .gitignore leaves out.
 */
export async function largeFilesIn(path: string, limit = LEFT_OUT_BYTES, root = path): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== ".git" && !IGNORED_FOLDERS.includes(entry.name)) found.push(...(await largeFilesIn(child, limit, root)));
    } else if (entry.isFile() && (await stat(child).then((s) => s.size, () => 0)) > limit) {
      found.push(relative(root, child).replaceAll("\\", "/"));
    }
  }
  return found.sort();
}

/** What making a folder a repository did, for the chat's report. */
export interface MadeRepository {
  branch: string;
  /** Zomfy wrote the .gitignore (none was there). */
  wroteIgnore: boolean;
  /** Files over the size limit, added to the .gitignore. */
  leftOut: string[];
  /** No identity was set, so the repository got a local one. */
  localIdentity: boolean;
}

/**
 * Makes `path` a git repository with a first commit: git init on the person's default branch, a
 * .gitignore when there is none, files over `limit` left out through it, a local identity when none
 * is set, and the first commit of everything else. A step already done (a restart midway) is skipped.
 */
export async function makeRepository(path: string, limit = LEFT_OUT_BYTES): Promise<MadeRepository> {
  const refusal = await repositoryRefusal(path);
  if (refusal) throw new Error(refusal);
  const top = await git(path, ["rev-parse", "--show-toplevel"], { quiet: true }).catch(() => null);
  if (!top) await git(path, ["init", "-b", await initialBranch(path)]);
  const ignore = join(path, ".gitignore");
  if (!existsSync(ignore)) await writeFile(ignore, GITIGNORE);
  const wroteIgnore = (await readFile(ignore, "utf8")).startsWith(IGNORE_HEADER);
  const committed = await git(path, ["rev-parse", "--verify", "-q", "HEAD"], { quiet: true }).then(() => true, () => false);
  const leftOut = committed ? await leftOutForSize(path) : await leaveOutLarge(path, limit);
  let localIdentity = false;
  for (const [key, value] of [
    ["user.name", "Zomfy"],
    ["user.email", "zomfy@localhost"],
  ] as const) {
    const set = await git(path, ["config", "--get", key], { quiet: true }).then((v) => v.trim().length > 0, () => false);
    if (set) continue;
    await git(path, ["config", "--local", key, value]);
    localIdentity = true;
  }
  if (!committed) {
    await git(path, ["add", "-A"], { timeoutMs: 600_000 });
    await git(path, ["commit", "--allow-empty", "-m", "First commit, made by Zomfy to split work"], { timeoutMs: 600_000 });
  }
  const branch = await currentBranch(path);
  if (!branch) throw new GitError(`${path} is not on a branch after git init`, "");
  return { branch, wroteIgnore, leftOut, localIdentity };
}

/** Untracked files over `limit` git would add, added to the .gitignore under Zomfy's heading. */
async function leaveOutLarge(path: string, limit: number): Promise<string[]> {
  const already = new Set(await leftOutForSize(path));
  const candidates = (await git(path, ["-c", "core.quotePath=false", "ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
  const large: string[] = [];
  for (const file of candidates) {
    if ((await stat(join(path, file)).then((s) => s.size, () => 0)) > limit) large.push(file);
  }
  const fresh = large.filter((f) => !already.has(f));
  if (fresh.length > 0) {
    const ignore = join(path, ".gitignore");
    const text = await readFile(ignore, "utf8");
    const heading = text.includes(LEFT_OUT_HEADING) ? "" : `${text.endsWith("\n") ? "" : "\n"}\n${LEFT_OUT_HEADING}\n`;
    await appendFile(ignore, `${heading}${fresh.map((f) => `/${ignorePattern(f)}`).join("\n")}\n`);
  }
  return [...already, ...fresh].sort();
}

/** A path as a .gitignore line that matches it alone. */
function ignorePattern(file: string): string {
  return file.replace(/[\\*?[\]!#]/g, (c) => `\\${c}`).replace(/ $/, "\\ ");
}

/** The files Zomfy left out of the repository for their size, as listed in its .gitignore. */
export async function leftOutForSize(path: string): Promise<string[]> {
  const text = await readFile(join(path, ".gitignore"), "utf8").catch(() => "");
  const at = text.indexOf(LEFT_OUT_HEADING);
  if (at < 0) return [];
  const lines = text.slice(at + LEFT_OUT_HEADING.length).split(/\r?\n/);
  const files: string[] = [];
  for (const line of lines.slice(1)) {
    if (!line.trim() || line.startsWith("#")) break;
    files.push(line.replace(/^\//, "").replace(/\\(.)/g, "$1"));
  }
  return files;
}

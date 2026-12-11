import { afterEach, beforeEach, describe, expect, test, setDefaultTimeout } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git-cli.ts";
import { largeFilesIn, leftOutForSize, makeRepository, repositoryRefusal } from "./split-repository.ts";

// Real git on Windows takes seconds per test (docs/research/test-suite-audit.md).
setDefaultTimeout(60_000);

// Making a folder a git repository for split_work, always in a temporary folder, with git reading no
// one's own settings: an empty global config of the test's own and no system config.

let root: string;
let folder: string;
let globalConfig: string;
const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "split-repo-"));
  folder = join(root, "work");
  await mkdir(folder);
  globalConfig = join(root, "gitconfig");
  await writeFile(globalConfig, "");
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});

afterEach(async () => {
  for (const [key, value] of [
    ["GIT_CONFIG_GLOBAL", saved.global],
    ["GIT_CONFIG_NOSYSTEM", saved.nosystem],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(root, { recursive: true, force: true });
});

async function tracked(): Promise<string[]> {
  return (await git(folder, ["ls-files"])).split("\n").filter(Boolean).sort();
}

describe("makeRepository", () => {
  test("makes a folder a repository with a .gitignore that leaves out secrets and heavy outputs", async () => {
    await mkdir(join(folder, "node_modules", "dep"), { recursive: true });
    await mkdir(join(folder, "src"));
    await mkdir(join(folder, "__pycache__"));
    await writeFile(join(folder, "src", "app.py"), "print(1)\n");
    await writeFile(join(folder, ".env"), "SECRET=1\n");
    await writeFile(join(folder, ".env.local"), "SECRET=2\n");
    await writeFile(join(folder, ".env.example"), "SECRET=\n");
    await writeFile(join(folder, "node_modules", "dep", "index.js"), "x\n");
    await writeFile(join(folder, "__pycache__", "app.pyc"), "x\n");
    const made = await makeRepository(folder);
    expect(made).toEqual({ branch: "main", wroteIgnore: true, leftOut: [], localIdentity: true });
    expect(await tracked()).toEqual([".env.example", ".gitignore", "src/app.py"]);
    expect((await git(folder, ["status", "--porcelain"])).trim()).toBe("");
    expect(await git(folder, ["log", "--format=%s"])).toBe("First commit, made by Zomfy to split work");
  });

  test("keeps a .gitignore that was there", async () => {
    await writeFile(join(folder, ".gitignore"), "secret.txt\n");
    await writeFile(join(folder, "secret.txt"), "x\n");
    await writeFile(join(folder, "a.txt"), "x\n");
    const made = await makeRepository(folder);
    expect(made.wroteIgnore).toBe(false);
    expect(await readFile(join(folder, ".gitignore"), "utf8")).toBe("secret.txt\n");
    expect(await tracked()).toEqual([".gitignore", "a.txt"]);
  });

  test("leaves large files out through the .gitignore, as the approval card previewed", async () => {
    await mkdir(join(folder, "data"));
    await writeFile(join(folder, "data", "big file.bin"), "x".repeat(2000));
    await writeFile(join(folder, "small.txt"), "x");
    // Inside a folder the new .gitignore leaves out anyway: not listed.
    await mkdir(join(folder, "node_modules"));
    await writeFile(join(folder, "node_modules", "huge.bin"), "x".repeat(2000));
    expect(await largeFilesIn(folder, 1000)).toEqual(["data/big file.bin"]);
    const made = await makeRepository(folder, 1000);
    expect(made.leftOut).toEqual(["data/big file.bin"]);
    expect(await tracked()).toEqual([".gitignore", "small.txt"]);
    expect(await readFile(join(folder, ".gitignore"), "utf8")).toContain("# Left out by Zomfy: over 50 MB, too large for git.\n/data/big file.bin\n");
    expect(await leftOutForSize(folder)).toEqual(["data/big file.bin"]);
    // Nothing shows as new afterwards.
    expect((await git(folder, ["status", "--porcelain"])).trim()).toBe("");
  });

  test("gives the repository a local identity only when none is set, and starts on init.defaultBranch", async () => {
    await writeFile(globalConfig, "[user]\n\tname = Person\n\temail = person@example.com\n[init]\n\tdefaultBranch = trunk\n");
    await writeFile(join(folder, "a.txt"), "x\n");
    const made = await makeRepository(folder);
    expect(made.localIdentity).toBe(false);
    expect(made.branch).toBe("trunk");
    expect(await git(folder, ["config", "--local", "--get", "user.name"], { quiet: true }).catch(() => "")).toBe("");
    expect(await git(folder, ["log", "--format=%an"])).toBe("Person");
    // The person's own config is not touched.
    expect(await readFile(globalConfig, "utf8")).not.toContain("Zomfy");
  });

  test("with no identity set, the repository's own config gets Zomfy's", async () => {
    await writeFile(join(folder, "a.txt"), "x\n");
    await makeRepository(folder);
    expect(await git(folder, ["config", "--local", "--get", "user.email"])).toBe("zomfy@localhost");
    expect(await git(folder, ["log", "--format=%an <%ae>"])).toBe("Zomfy <zomfy@localhost>");
    expect(await readFile(globalConfig, "utf8")).toBe("");
  });

  test("picks up where a setup cut short stopped, and changes nothing the second time", async () => {
    await writeFile(join(folder, "a.txt"), "x\n");
    await writeFile(join(folder, "big.bin"), "x".repeat(2000));
    // Cut short after git init: no .gitignore, no commit yet.
    await git(folder, ["init", "-q", "-b", "main"]);
    const made = await makeRepository(folder, 1000);
    expect(made).toEqual({ branch: "main", wroteIgnore: true, leftOut: ["big.bin"], localIdentity: true });
    expect(await tracked()).toEqual([".gitignore", "a.txt"]);
    const again = await makeRepository(folder, 1000);
    expect(again).toEqual({ branch: "main", wroteIgnore: true, leftOut: ["big.bin"], localIdentity: false });
    expect((await git(folder, ["rev-list", "--count", "HEAD"])).trim()).toBe("1");
  });
});

describe("repositoryRefusal", () => {
  test("allows a plain folder and one that is a repository already", async () => {
    expect(await repositoryRefusal(folder)).toBeNull();
    await git(folder, ["init", "-q"]);
    expect(await repositoryRefusal(folder)).toBeNull();
  });

  test("refuses a folder that holds a repository, and makes nothing", async () => {
    await mkdir(join(folder, "apps", "web"), { recursive: true });
    await git(join(folder, "apps", "web"), ["init", "-q"]);
    expect(await repositoryRefusal(folder)).toContain("holds git repositories of its own (apps/web)");
    await expect(makeRepository(folder)).rejects.toThrow("holds git repositories");
    expect(existsSync(join(folder, ".git"))).toBe(false);
    expect(existsSync(join(folder, ".gitignore"))).toBe(false);
  });

  test("refuses a folder inside a repository", async () => {
    await git(root, ["init", "-q"]);
    expect(await repositoryRefusal(folder)).toContain("is inside the git repository");
    await expect(makeRepository(folder)).rejects.toThrow("inside the git repository");
    expect(existsSync(join(folder, ".git"))).toBe(false);
  });
});

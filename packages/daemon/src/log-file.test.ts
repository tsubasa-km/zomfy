import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogFile } from "./log-file.ts";
import { keepLogIn, log, setLogFilter } from "./log.ts";

// docs/specs/daemon-log-file.md: the daemon's log in two files of at most 5 MB, written without
// ever holding up or failing the daemon.

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "zomfy-log-"));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  keepLogIn(null);
  setLogFilter(null);
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

test("lines are queued at once and reach the file in order, its folder made when missing", async () => {
  const dir = join(await tempDir(), "logs");
  const file = new LogFile(dir);
  file.write("one\n");
  file.write("two\n");
  // Nothing waited on the disk.
  expect(existsSync(file.path)).toBe(false);
  await file.flushed();
  file.write("three\n");
  await file.flushed();
  expect(await readFile(file.path, "utf8")).toBe("one\ntwo\nthree\n");
});

test("past the size cap the file moves to daemon.log.1, replacing the older one", async () => {
  const file = new LogFile(await tempDir(), { maxBytes: 100 });
  const line = (n: number) => `${String(n).padStart(3, "0")} ${"x".repeat(25)}\n`; // 30 bytes
  for (let n = 0; n < 12; n++) {
    file.write(line(n));
    await file.flushed();
  }
  const current = await readFile(file.path, "utf8");
  const older = await readFile(file.olderPath, "utf8");
  expect(current.length).toBeLessThanOrEqual(100);
  expect(older.length).toBeLessThanOrEqual(100);
  // The newest lines are kept, in order, across the two files.
  expect(older + current).toBe([6, 7, 8, 9, 10, 11].map(line).join(""));
});

test("a file that cannot be written drops lines, counted, and writing resumes after the pause", async () => {
  const dir = await tempDir();
  let now = 1_000;
  const file = new LogFile(dir, { retryAfterMs: 30_000, now: () => now });
  // A folder where the file should be: as a locked file or a full disk would, every write fails.
  await mkdir(file.path);
  file.write("lost 1\n");
  await file.flushed();
  // Paused: lines are counted, not written or queued.
  file.write("lost 2\n");
  file.write("lost 3\n");
  await file.flushed();

  await rm(file.path, { recursive: true });
  now += 30_000;
  file.write("back\n");
  await file.flushed();
  const text = await readFile(file.path, "utf8");
  expect(text).toBe(`${new Date(now).toISOString()} [zomfy] 3 log lines were dropped while this file could not be written\nback\n`);
});

test("a rotation that fails stops writing, so the files never pass their cap", async () => {
  const file = new LogFile(await tempDir(), { maxBytes: 20 });
  // A non-empty folder where daemon.log.1 goes: the rename onto it fails.
  await mkdir(join(file.olderPath, "held"), { recursive: true });
  file.write("0123456789012345\n");
  await file.flushed();
  file.write("needs a rotation\n");
  await file.flushed();
  expect(await readFile(file.path, "utf8")).toBe("0123456789012345\n");
});

test("lines past the queue's cap are dropped and counted, not held in memory", async () => {
  const file = new LogFile(await tempDir(), { maxQueuedBytes: 9 });
  file.write("aaaa\n"); // taken by the writer at once
  file.write("bbbb\n"); // waits while the first is written
  file.write("cccc\n"); // 10 bytes would wait: over the cap
  await file.flushed();
  const text = await readFile(file.path, "utf8");
  expect(text).toContain("aaaa\n");
  expect(text).toContain("bbbb\n");
  expect(text).toContain(" 1 log lines were dropped while this file could not be written\n");
  expect(text).not.toContain("cccc");
});

test("log() writes each line to the file timed and redacted like stderr", async () => {
  const dir = await tempDir();
  const file = keepLogIn(dir)!;
  setLogFilter((message) => message.replaceAll("hunter2", "[secret PASSWORD]"));
  log("signed in with hunter2");
  await file.flushed();
  const text = await readFile(join(dir, "daemon.log"), "utf8");
  expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \[zomfy\] signed in with \[secret PASSWORD\]\n$/);
  expect((await stat(join(dir, "daemon.log"))).size).toBe(Buffer.byteLength(text));
});

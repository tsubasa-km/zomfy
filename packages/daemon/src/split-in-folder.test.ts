import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Folder, Project } from "@zomfy/protocol";
import type { SessionRecord } from "./session-registry.ts";
import { SplitCoordinator, type SplitCoordinatorDeps, type ToolResult } from "./split-coordinator.ts";
import { reportIn, splitDonePrompt } from "./split-notes.ts";
import { SplitStore } from "./split-store.ts";

// split_work with worktrees: false, in a folder that is not a git repository, with chats and turns faked.

let root: string;
let records: Map<string, SessionRecord>;
let pending: Map<string, AbortController>;
let turns: { sessionId: string; text: string }[];
let asked: number;
let helperPrompts: Map<string, string>;
let helperWork: (title: string, signal: AbortSignal) => Promise<{ text: string; done: boolean }>;
let n: number;
let atOnce: { now: number; most: number };

const project = (): Project => ({ id: "p", name: "notes", path: join(root, "work"), kind: "folder" });

function chat(fields: Partial<SessionRecord> & { id: string }): SessionRecord {
  const record = { title: "", status: "idle", folderId: "f", cwd: join(root, "work"), options: { model: null, effort: null, permissionMode: "default" }, ...fields } as SessionRecord;
  records.set(record.id, record);
  return record;
}

function deps(): SplitCoordinatorDeps {
  const never = () => {
    throw new Error("no worktree, git or merge here");
  };
  return {
    sessions: {
      get: (id) => records.get(id),
      all: () => [...records.values()],
      create: (fields) => chat({ ...fields, id: `helper-${++n}` } as SessionRecord),
      update: (id, patch) => void Object.assign(records.get(id)!, patch),
      transcript: async () => [],
      removeFolder: never,
    },
    folders: {
      requireFolder: (id) => {
        if (id !== "f") throw new Error(`Unknown folder ${id}`);
        const folder: Folder = { id: "f", projectId: "p", name: "notes", path: join(root, "work"), branch: null, isPrimary: true, createdAt: 0 };
        return { folder, project: project() };
      },
      isScratch: () => false,
      createFolder: never,
      removeFolder: never,
      becomeGit: never,
    },
    pendingTurns: pending,
    isStepTurn: () => false,
    leaving: () => false,
    autoApprove: new Set(),
    notice: () => undefined,
    confirm: async () => {
      asked++;
      return false;
    },
    startTurn: async (sessionId, text) => {
      turns.push({ sessionId, text });
      return "end_turn";
    },
    runHelperTurn: async (sessionId, text) => {
      const abort = new AbortController();
      pending.set(sessionId, abort);
      atOnce.most = Math.max(atOnce.most, ++atOnce.now);
      const { title } = records.get(sessionId)!;
      helperPrompts.set(title, text);
      try {
        const said = await helperWork(title, abort.signal);
        return { ...said, stopReason: abort.signal.aborted ? "cancelled" : "end_turn" };
      } finally {
        atOnce.now--;
        pending.delete(sessionId);
      }
    },
    releaseFinishedTurn: never,
    closeTerminals: never,
    runSetupHook: never,
    runArchiveHook: never,
    store: new SplitStore(join(root, "splits.json")),
    pollMs: 2,
  };
}

const ask = (...titles: string[]) => ({ worktrees: false, goal: "Pick a library", parts: titles.map((title) => ({ title, task: `Look into ${title}` })) });
const text = (result: ToolResult) => `${result.isError ? "refused: " : ""}${result.result}`;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "split-folder-"));
  records = new Map();
  pending = new Map();
  turns = [];
  asked = 0;
  helperPrompts = new Map();
  helperWork = async (title) => ({ text: `about ${title}`, done: true });
  n = 0;
  atOnce = { now: 0, most: 0 };
  chat({ id: "c1" });
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("split_work without worktrees", () => {
  test("runs helpers in the chat's folder without asking, and reports every answer in order in one turn", async () => {
    const splits = new SplitCoordinator(deps());
    helperWork = async (title) => {
      if (title === "Alpha") await Bun.sleep(20);
      return { text: `about ${title}`, done: true };
    };
    expect(text(await splits.call("c1", ask("Alpha", "Beta", "Gamma")))).toStartWith("Started Alpha, Beta, Gamma");
    await splits.settled();
    expect(asked).toBe(0);
    expect(turns).toHaveLength(1);
    expect(turns[0]!.text).toMatch(/1\. Alpha: done[\s\S]*about Alpha[\s\S]*2\. Beta: done[\s\S]*3\. Gamma: done/);
    const helpers = [...records.values()].filter((r) => r.parentId === "c1");
    expect(helpers.map((h) => [h.folderId, h.cwd, h.options.permissionMode])).toEqual(Array(3).fill(["f", join(root, "work"), "default"]));
    expect(helperPrompts.get("Beta")).toContain("Other helpers take: Alpha, Gamma");
    // The folder was not made a repository, and nothing was written to it.
    expect(await readdir(root)).toEqual(["splits.json"]);
  });

  test("the chat may work on meanwhile; the report waits for its turn to end", async () => {
    const splits = new SplitCoordinator(deps());
    pending.set("c1", new AbortController());
    await splits.call("c1", ask("Alpha"));
    expect(splits.turnNote("c1")).toContain("you may go on");
    const settled = splits.settled();
    await Bun.sleep(30);
    expect(turns).toHaveLength(0);
    pending.delete("c1");
    await settled;
    expect(turns[0]!.text).toContain("about Alpha");
  });

  test("another chat in the folder is not held up, and one chat runs one split at a time", async () => {
    const splits = new SplitCoordinator(deps());
    chat({ id: "c2" });
    let finish = () => {};
    const wait = new Promise<void>((resolve) => (finish = resolve));
    helperWork = async (title) => {
      await wait;
      return { text: title, done: true };
    };
    await splits.call("c1", ask("Alpha"));
    expect(splits.running("c2")).toBe(false);
    expect(text(await splits.call("c1", ask("Beta")))).toContain("still running (Alpha)");
    expect(text(await splits.call("c1", { parts: [] }))).toContain("still running (Alpha)");
    expect(text(await splits.call("c2", ask("Beta")))).toStartWith("Started Beta");
    finish();
    await splits.settled();
    expect(turns.map((t) => t.sessionId).sort()).toEqual(["c1", "c2"]);
  });

  test("runs at most four helpers at once", async () => {
    const splits = new SplitCoordinator(deps());
    helperWork = async (title) => {
      // Long enough for every helper let in to have started, on a busy machine too.
      await Bun.sleep(300);
      return { text: title, done: true };
    };
    await splits.call("c1", ask("a", "b", "c", "d", "e", "f"));
    await splits.settled();
    expect(atOnce.most).toBe(4);
  });

  test("runs in plan mode, its helpers in the default mode", async () => {
    records.get("c1")!.options.permissionMode = "plan";
    const splits = new SplitCoordinator(deps());
    await splits.call("c1", ask("Alpha"));
    await splits.settled();
    expect(records.get("helper-1")!.options.permissionMode).toBe("default");
    expect(records.get("c1")!.options.permissionMode).toBe("plan");
  });

  test("says which helper did not finish, with what it had found; a stop reaches them all", async () => {
    const splits = new SplitCoordinator(deps());
    helperWork = async (title, signal) => {
      if (title === "Beta") await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      return { text: `half of ${title}`, done: title !== "Alpha" };
    };
    await splits.call("c1", ask("Alpha", "Beta"));
    while (helperPrompts.size < 2) await Bun.sleep(2);
    expect((await splits.manage("c1", { action: "stop" })).result).not.toContain("worktree");
    await splits.settled();
    expect(turns[0]!.text).toMatch(/Alpha: not done[\s\S]*half of Alpha[\s\S]*Beta: not done \(its turn ended: cancelled\)[\s\S]*half of Beta/);
  });

  test("refuses parts that own files, too many parts, and none", async () => {
    const splits = new SplitCoordinator(deps());
    expect(text(await splits.call("c1", { worktrees: false, parts: [{ title: "A", task: "x", owns: ["a.ts"] }] }))).toContain("Leave out worktrees: false");
    expect(text(await splits.call("c1", ask("a", "b", "c", "d", "e", "f", "g")))).toContain("at most 6");
    expect(text(await splits.call("c1", ask()))).toContain("at least one");
    expect(splits.running("c1")).toBe(false);
  });

  test("its helpers stay barred from the project after a restart, and may not split", async () => {
    const splits = new SplitCoordinator(deps());
    await splits.call("c1", ask("Alpha"));
    await splits.settled();
    const after = new SplitCoordinator(deps());
    await after.recover();
    expect([after.isReader("helper-1"), after.isHelper("helper-1"), after.offered("helper-1")]).toEqual([true, true, false]);
    expect(after.isReader("c1")).toBe(false);
  });

  test("a restart tells the chat which answers can still be read and which were cut short", async () => {
    await writeFile(
      join(root, "splits.json"),
      JSON.stringify({
        running: [{ sessionId: "c1", parentPath: root, titles: ["Alpha", "Beta"], startedAt: 0, worktrees: [], inFolder: [{ sessionId: "h1", title: "Alpha", finished: true }, { sessionId: "h2", title: "Beta" }] }],
        kept: [],
        helpers: ["h1", "h2"],
        readers: ["h1", "h2"],
      }),
    );
    await new SplitCoordinator(deps()).recover();
    while (turns.length === 0) await Bun.sleep(2);
    expect(turns[0]!.text).toContain("read_session: Alpha (sessionId h1)");
    expect(turns[0]!.text).toContain("Cut short: Beta");
  });
});

test("a report is cut whole out of saved context, of either kind", () => {
  for (const inFolder of [true, false]) {
    const report = splitDonePrompt("found it", inFolder);
    expect(reportIn(`before\n\n${report}\n\nafter`)).toBe(report);
  }
});

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, setDefaultTimeout } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Project, Folder } from "@zomfy/protocol";
import { git } from "./git-cli.ts";
import { copyRepo, makeTemplateRepo } from "./git-repo.fixture.ts";
import type { SessionRecord } from "./session-registry.ts";
import { SplitCoordinator, type SplitCoordinatorDeps } from "./split-coordinator.ts";
import { SplitStore } from "./split-store.ts";

// Real git on Windows takes seconds: a test here takes 3-10 s alone and up to 28 s in a parallel run
// on a busy machine (docs/research/test-suite-audit.md), as repo-layout's and worktree-cleanup's do.
// bun 1.4 resets the preload's default for each file.
setDefaultTimeout(60_000);

// The coordinator against real git worktrees, with chats and turns faked: who may split, one split
// per folder, holding the folder while merging, the report turn, stops, restarts and tidying up.

let root: string;
let repo: string;
let chatPath: string;
let folders: Map<string, Folder>;
let records: Map<string, SessionRecord>;
let pending: Map<string, AbortController>;
let notices: string[];
let turns: { sessionId: string; text: string }[];
let turnReply: string;
let helperWork: (part: string, cwd: string, signal: AbortSignal) => Promise<string>;
let storePath: string;
let n: number;
let helperDone: boolean | undefined;
let agrees: boolean;
let leavingChats: Set<string>;
let asked: Record<string, unknown>[];

/** Every coordinator a test makes, so afterEach can wait for its splits before deleting their folders. */
let made: SplitCoordinator[] = [];
class Tracked extends SplitCoordinator {
  constructor(d: SplitCoordinatorDeps) {
    super(d);
    made.push(this);
  }
}

/** The one project every folder here belongs to; a test may make it a folder project. */
let theProject: Project;
const project = (): Project => theProject;

function chat(fields: Partial<SessionRecord> & { id: string; folderId: string }): SessionRecord {
  const record = { title: "", status: "idle", createdAt: 0, turnStartedAt: null, claudeSessionId: null, cwd: "", options: { model: null, effort: null, permissionMode: "default" }, ...fields } as SessionRecord;
  records.set(record.id, record);
  return record;
}

async function commit(cwd: string, file: string, text: string): Promise<void> {
  await writeFile(join(cwd, file), text);
  await git(cwd, ["add", file]);
  await git(cwd, ["commit", "-m", `edit ${file}`]);
}

function deps(extra: Partial<SplitCoordinatorDeps> = {}): SplitCoordinatorDeps {
  return {
    sessions: {
      get: (id) => records.get(id),
      all: () => [...records.values()],
      create: (fields) => chat({ ...fields, id: `helper-${++n}`, folderId: fields.folderId! }),
      update: (id, patch) => void Object.assign(records.get(id)!, patch),
      transcript: async () => [],
      removeFolder: async (folderId) => {
        for (const [id, r] of records) if (r.folderId === folderId) records.delete(id);
      },
    },
    folders: {
      requireFolder: (id) => {
        const folder = folders.get(id);
        if (!folder) throw new Error(`Unknown workspace ${id}`);
        return { folder, project: project() };
      },
      isScratch: () => false,
      createFolder: async (p) => {
        const path = join(root, p.name);
        await git(theProject.path, ["worktree", "add", "-b", `me/${p.name}`, path, p.baseRef!]);
        const folder: Folder = { id: p.name, projectId: "p", name: p.name, path, branch: `me/${p.name}`, isPrimary: false, createdAt: 0 };
        folders.set(folder.id, folder);
        return folder;
      },
      removeFolder: async (p) => {
        await git(theProject.path, ["worktree", "remove", folders.get(p.folderId)!.path]);
        folders.delete(p.folderId);
      },
      // As the registry does: a git project now, its folders on the new branch.
      becomeGit: async () => {
        theProject = { ...theProject, kind: "git", newThreadWorktrees: false };
        const branch = (await git(theProject.path, ["branch", "--show-current"])).trim();
        for (const f of folders.values()) if (f.path === theProject.path) f.branch = branch;
      },
    },
    pendingTurns: pending,
    isStepTurn: () => false,
    leaving: (id) => leavingChats.has(id),
    autoApprove: new Set(),
    notice: (_id, title) => void notices.push(title),
    confirm: async (_id, input) => {
      asked.push(input);
      return agrees;
    },
    // Like a real turn: it starts with whatever the chat had saved for it, and a turn that ran takes it.
    startTurn: async (sessionId, text) => {
      const record = records.get(sessionId)!;
      turns.push({ sessionId, text: [record.seedContext, text].filter(Boolean).join("\n\n") });
      if (turnReply === "end_turn") record.seedContext = null;
      return turnReply;
    },
    runHelperTurn: async (sessionId) => {
      const abort = new AbortController();
      pending.set(sessionId, abort);
      try {
        const record = records.get(sessionId)!;
        const text = await helperWork(record.title, record.cwd, abort.signal);
        return { text, stopReason: abort.signal.aborted ? "cancelled" : "end_turn", ...(helperDone === undefined ? {} : { done: helperDone }) };
      } finally {
        pending.delete(sessionId);
      }
    },
    releaseFinishedTurn: async () => undefined,
    closeTerminals: () => undefined,
    runSetupHook: async () => null,
    runArchiveHook: async () => undefined,
    store: new SplitStore(storePath),
    pollMs: 10,
    ...extra,
  };
}

const parts = {
  parts: [
    { title: "Greeting", task: "Write hello.txt", owns: ["hello.txt"] },
    { title: "Farewell", task: "Write bye.txt", owns: ["bye.txt"] },
  ],
};
const file = (title: string) => (title === "Greeting" ? "hello.txt" : "bye.txt");

/** Waits until `check` holds, however long real git takes; the test's own timeout bounds it. */
async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  while (!(await check())) await Bun.sleep(10);
}

/** Waits until the report turn has started (or the time is up). */
async function reported(): Promise<string> {
  // However long real merges take on a busy machine; the test's timeout bounds the wait.
  await until(() => turns.length > 0);
  return turns[0]?.text ?? "";
}

// Every test starts from a copy of one repository (main, a.txt "one"), made once for the file.
let template: Awaited<ReturnType<typeof makeTemplateRepo>>;
beforeAll(async () => {
  template = await makeTemplateRepo("a.txt", "one\n");
}, 30_000);
afterAll(() => template.remove(), 30_000);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "split-coord-"));
  repo = join(root, "repo");
  chatPath = join(root, "chat");
  storePath = join(root, "splits.json");
  n = 0;
  folders = new Map();
  records = new Map();
  pending = new Map();
  notices = [];
  turns = [];
  turnReply = "end_turn";
  // Helpers that finish say so, as a Claude helper does in its structured result.
  helperDone = true;
  agrees = true;
  leavingChats = new Set();
  asked = [];
  helperWork = async (title, cwd) => {
    await commit(cwd, file(title), `${title}\n`);
    return `did ${title}`;
  };
  theProject = { id: "p", name: "repo", path: repo, kind: "git" };
  await copyRepo(template.path, repo);
  await git(repo, ["worktree", "add", "-b", "me/chat", chatPath]);
  folders.set("main", { id: "main", projectId: "p", name: "repo", path: repo, branch: "main", isPrimary: true, createdAt: 0 });
  folders.set("chat", { id: "chat", projectId: "p", name: "chat", path: chatPath, branch: "me/chat", isPrimary: false, createdAt: 0 });
  chat({ id: "c1", folderId: "chat", cwd: chatPath });
}, 30_000);

afterEach(async () => {
  // On Windows a folder git still works in cannot be removed: let every split finish first. The list
  // is taken first, so a split one test left hanging cannot hold up every test after it.
  const coordinators = made;
  made = [];
  await Promise.all(coordinators.map((m) => m.settled()));
  await rm(root, { recursive: true, force: true });
}, 30_000);

describe("SplitCoordinator", () => {
  test("is offered to a chat in a worktree or the main checkout, not a side chat or a manager", () => {
    const splits = new Tracked(deps());
    chat({ id: "primary", folderId: "main" });
    chat({ id: "side", folderId: "chat", sideOf: "c1" });
    chat({ id: "mgr", folderId: "chat", role: "manager" });
    expect(["c1", "primary", "side", "mgr"].map((id) => splits.offered(id))).toEqual([true, true, false, false]);
  });

  test("is offered in a folder project, but not in a project with several repositories", () => {
    theProject = { ...theProject, kind: "folder" };
    const splits = new Tracked(deps());
    expect(splits.offered("c1")).toBe(true);
    theProject = { ...theProject, kind: "git", repos: [{ path: "other", kind: "git" }] };
    expect(splits.offered("c1")).toBe(false);
  });

  test("returns at once, merges the parts, deletes their branches and reports in the chat's next turn", async () => {
    const splits = new Tracked(deps());
    const started = await splits.call("c1", parts);
    expect(started.isError).toBeUndefined();
    expect(started.result).toContain("Started 2 parts");
    const report = await reported();
    expect(report).toContain("2 merged");
    expect(await readFile(join(chatPath, "hello.txt"), "utf8")).toBe("Greeting\n");
    // Merged into the chat's branch, so deleted from there; nothing is left behind.
    expect((await git(repo, ["branch", "--list", "me/chat-*"])).trim()).toBe("");
    expect([...folders.keys()].sort()).toEqual(["chat", "main"]);
    // Helpers are known as helpers, and may not split in turn.
    expect(splits.offered("helper-1")).toBe(false);
    expect(splits.isHelper("helper-1")).toBe(true);
  });

  test("two calls at once start one split", async () => {
    const splits = new Tracked(deps());
    const results = await Promise.all([splits.call("c1", parts), splits.call("c1", parts)]);
    expect(results.filter((r) => !r.isError)).toHaveLength(1);
    expect(results.find((r) => r.isError)?.result).toContain("still running");
    await reported();
  });

  test("refuses in plan mode and while another chat works in the folder", async () => {
    const splits = new Tracked(deps());
    records.get("c1")!.options.permissionMode = "plan";
    expect((await splits.call("c1", parts)).result).toContain("plan mode");
    records.get("c1")!.options.permissionMode = "default";
    chat({ id: "other", folderId: "chat" });
    pending.set("other", new AbortController());
    expect((await splits.call("c1", parts)).result).toContain("Another chat is working in this folder");
  });

  test("merges nothing while any chat in the folder has a turn running", async () => {
    const splits = new Tracked(deps());
    // The turn that called split_work is still running.
    pending.set("c1", new AbortController());
    await splits.call("c1", parts);
    // Both parts done, so only the running turn keeps the merge back; then forty polls' worth of time.
    await until(async () => (await splits.manage("c1", { action: "status" })).result.split("waiting to be merged").length === 3);
    await Bun.sleep(400);
    expect(await git(chatPath, ["log", "--format=%s"])).not.toContain("split_work");
    expect(splits.busy("c1")).toContain("still running");
    pending.delete("c1");
    expect(await reported()).toContain("2 merged");
    expect(splits.busy("c1")).toBeNull();
  });

  test("a stop reaches a helper whose turn had not registered yet", async () => {
    let aborted = 0;
    let register!: () => void;
    const registering = new Promise<void>((resolve) => (register = resolve));
    const splits = new Tracked(
      deps({
        // The helpers exist, but their turns register themselves only once the stop has been given.
        runHelperTurn: async (sessionId) => {
          await registering;
          const abort = new AbortController();
          pending.set(sessionId, abort);
          // Ten seconds is only a bound: a stop that never reaches the turn fails the count below.
          await Promise.race([new Promise((resolve) => abort.signal.addEventListener("abort", resolve)), Bun.sleep(10_000)]);
          pending.delete(sessionId);
          if (abort.signal.aborted) aborted++;
          return { text: "", stopReason: abort.signal.aborted ? "cancelled" : "end_turn" };
        },
      }),
    );
    await splits.call("c1", parts);
    await until(() => records.has("helper-1") && records.has("helper-2"));
    expect(pending.has("helper-1") || pending.has("helper-2")).toBe(false);
    expect((await splits.manage("c1", { action: "stop" })).result).toContain("Stopping");
    register();
    const report = await reported();
    expect(aborted).toBe(2);
    expect(report).toContain("0 merged");
    expect(report).toContain("stopped, not merged");
  });

  test("a report whose turn did not run stays saved, whole, for the chat's next turn", async () => {
    turnReply = "not-sent";
    const splits = new Tracked(deps());
    await splits.call("c1", parts);
    await reported();
    await splits.settled();
    expect(records.get("c1")!.seedContext).toContain("2 merged");
    expect(records.get("c1")!.seedContext).toContain("## 2. Farewell");
  });

  test("a report saved before a restart gets its turn after it", async () => {
    records.get("c1")!.seedContext = "[split_work] Every part you split off has finished. Report:\n\nSplit into 2 parts; 2 merged.";
    const splits = new Tracked(deps());
    await splits.recover();
    expect(await reported()).toContain("2 merged");
  });

  test("is not offered to agents that cannot say whether a part is done", () => {
    const splits = new Tracked(deps());
    chat({ id: "codex", folderId: "chat", agent: "codex" });
    expect(splits.offered("codex")).toBe(false);
  });

  test("tidies away a kept part once the chat has brought its work in", async () => {
    // Both parts touch a.txt; the second does not own it.
    helperWork = async (title, cwd) => {
      await commit(cwd, "a.txt", `${title}\n`);
      return "";
    };
    const splits = new Tracked(deps());
    await splits.call("c1", { parts: [{ title: "Greeting", task: "x", owns: ["a.txt"] }, { title: "Farewell", task: "y", owns: ["b.txt"] }] });
    // The second part reaches into a.txt, which it does not own: kept, not merged.
    expect(await reported()).toContain("Farewell: failed, not merged");
    expect((await splits.manage("c1", { action: "tidy" })).result).toContain("not in your branch yet");
    // The chat brings it in by hand, as the report says.
    await git(chatPath, ["merge", "me/chat-farewell"]).catch(() => undefined);
    await writeFile(join(chatPath, "a.txt"), "both\n");
    await git(chatPath, ["add", "a.txt"]);
    await git(chatPath, ["commit", "--no-edit"]);
    expect((await splits.manage("c1", { action: "tidy" })).result).toContain("Removed me/chat-farewell");
    expect(folders.has("chat-farewell")).toBe(false);
  });

  test("after a restart, aborts a merge that was under way and tells the chat", async () => {
    await commit(chatPath, "a.txt", "chat\n");
    await git(repo, ["branch", "other", "main"]);
    await git(repo, ["worktree", "add", join(root, "other"), "other"]);
    await commit(join(root, "other"), "a.txt", "other\n");
    await git(chatPath, ["merge", "other"]).catch(() => undefined);
    await writeFile(
      storePath,
      // The merge under way is of one of the split's parts ("other"), so recovery may abort it.
      JSON.stringify({
        running: [
          {
            sessionId: "c1",
            parentPath: chatPath,
            titles: ["A", "B"],
            startedAt: 0,
            merging: true,
            worktrees: [{ folderId: "other", name: "other", branch: "other", path: join(root, "other") }],
          },
        ],
        kept: [],
        helpers: ["h9"],
      }),
    );
    const splits = new Tracked(deps());
    await splits.recover();
    expect((await git(chatPath, ["status", "--porcelain"])).trim()).toBe("");
    // The chat hears it in a turn of its own, as it would a report.
    expect(await reported()).toContain("that merge was aborted");
    expect(notices).toContain("Parts split off were cut short by a restart");
    expect(splits.isHelper("h9")).toBe(true);
  });
});

describe("SplitCoordinator, after the split", () => {
  test("the report turn is not told the parts are still running", async () => {
    let seedAtReport: string | null | undefined = "unset";
    const splits = new Tracked(
      deps({
        startTurn: async (sessionId, text) => {
          seedAtReport = records.get(sessionId)!.seedContext;
          turns.push({ sessionId, text });
          return "end_turn";
        },
      }),
    );
    await splits.call("c1", parts);
    // While the parts run, every turn of the chat hears about them; nothing is stored for later.
    expect(splits.turnNote("c1")).toContain("still running");
    expect(records.get("c1")!.seedContext ?? "").not.toContain("still running");
    await reported();
    expect(seedAtReport ?? "").not.toContain("still running");
    expect(splits.turnNote("c1")).toBeNull();
  });

  test("a chat that finished its worktree can still tidy its kept parts", async () => {
    helperWork = async (title, cwd) => {
      await commit(cwd, "a.txt", `${title}\n`);
      return "";
    };
    const splits = new Tracked(deps());
    await splits.call("c1", { parts: [{ title: "Greeting", task: "x", owns: ["a.txt"] }, { title: "Farewell", task: "y", owns: ["b.txt"] }] });
    await reported();
    // finish_worktree moved the chat to the main checkout.
    records.get("c1")!.folderId = "main";
    expect(splits.manageOffered("c1")).toBe(true);
    expect((await splits.manage("c1", { action: "tidy" })).result).toContain("not in your branch yet");
  });

  test("a deleted chat leaves no kept parts behind in the store", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    helperWork = async () => {
      await gate;
      return "";
    };
    const splits = new Tracked(deps());
    await splits.call("c1", parts);
    await until(() => records.has("helper-2"));
    records.delete("c1");
    splits.forget("c1");
    release();
    await splits.settled();
    expect(splits.keptParts("c1")).toBe(0);
  });
});

describe("SplitCoordinator, what counts as done", () => {
  test("a part whose helper says it is not done is kept, not merged", async () => {
    helperDone = false;
    const splits = new Tracked(deps());
    await splits.call("c1", parts);
    const report = await reported();
    expect(report).toContain("0 merged");
    expect(report).toContain("its helper said the part is not done");
  });
});

describe("SplitCoordinator, what is merged and when", () => {
  test("a helper that does not say whether it is done is kept, not merged", async () => {
    helperDone = undefined;
    const splits = new Tracked(deps());
    await splits.call("c1", parts);
    expect(await reported()).toContain("did not say whether the part is done");
  });

  test("asks the chat to commit its own changes before merging into its folder", async () => {
    let asked = 0;
    const splits = new Tracked(
      deps({
        startTurn: async (sessionId, text) => {
          if (text.includes("uncommitted changes")) {
            asked++;
            // The chat does as asked.
            await git(chatPath, ["commit", "-am", "the chat's own work"]);
            return "end_turn";
          }
          turns.push({ sessionId, text: [records.get(sessionId)!.seedContext, text].filter(Boolean).join("\n\n") });
          records.get(sessionId)!.seedContext = null;
          return "end_turn";
        },
      }),
    );
    await splits.call("c1", parts);
    // While the parts run, the chat leaves a change uncommitted.
    await writeFile(join(chatPath, "a.txt"), "the chat's edit\n");
    expect(await reported()).toContain("2 merged");
    expect(asked).toBe(1);
  });

  test("a turn waiting on the merge reads the report, not that parts are still running", async () => {
    let held: Promise<void> | undefined;
    const splits = new Tracked(
      deps({
        notice: (_id, title) => {
          notices.push(title);
          if (title.startsWith("Merging")) held = splits.hold("chat");
        },
      }),
    );
    await splits.call("c1", parts);
    await until(() => held !== undefined);
    await held;
    // Released only once the report is saved and the split is over.
    expect(splits.turnNote("c1")).toBeNull();
    expect(records.get("c1")!.seedContext ?? turns[0]?.text ?? "").toContain("2 merged");
  });
});

describe("SplitCoordinator, a merge the person started", () => {
  test("is left alone after a restart", async () => {
    await commit(chatPath, "a.txt", "chat\n");
    await git(repo, ["branch", "mine", "main"]);
    await git(repo, ["worktree", "add", join(root, "mine"), "mine"]);
    await commit(join(root, "mine"), "a.txt", "mine\n");
    await git(chatPath, ["merge", "mine"]).catch(() => undefined);
    await writeFile(
      storePath,
      JSON.stringify({
        running: [{ sessionId: "c1", parentPath: chatPath, titles: ["A"], startedAt: 0, merging: true, worktrees: [] }],
        kept: [],
        helpers: [],
      }),
    );
    await new Tracked(deps()).recover();
    expect((await git(chatPath, ["status", "--porcelain"])).trim()).toContain("a.txt");
  });
});

describe("SplitCoordinator, the person's say", () => {
  test("asks once, with the plan, and starts nothing when the person says no", async () => {
    agrees = false;
    const splits = new Tracked(deps());
    const result = await splits.call("c1", parts);
    expect(result.isError).toBe(true);
    expect(result.result).toContain("did not want this split");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toEqual({ ...parts, zomfySplitFacts: { mergeInto: "me/chat" } });
    expect(splits.running("c1")).toBe(false);
    expect([...folders.keys()].sort()).toEqual(["chat", "main"]);
  });

  test("is not asked about a split that cannot run", async () => {
    await writeFile(join(chatPath, "a.txt"), "uncommitted\n");
    const splits = new Tracked(deps());
    expect((await splits.call("c1", parts)).result).toContain("uncommitted changes");
    expect(asked).toHaveLength(0);
  });

  test("says where each part is", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    helperWork = async (title, cwd) => {
      if (title === "Farewell") await gate;
      await commit(cwd, file(title), `${title}\n`);
      return "";
    };
    const splits = new Tracked(deps());
    await splits.call("c1", parts);
    try {
      // Worktrees are added one at a time, so Greeting can finish before Farewell has its worktree
      // and starts working: wait for both, not for Greeting alone. Farewell then works until released.
      let status = "";
      await until(async () => {
        status = (await splits.manage("c1", { action: "status" })).result;
        return status.includes("Greeting: finished") && status.includes("Farewell: working");
      });
      expect(status).toContain("- Greeting: finished, waiting to be merged");
      expect(status).toContain("- Farewell: working");
    } finally {
      // Even when a check fails: a helper left waiting would hold the folder past the test.
      release();
    }
    await reported();
  });
});

describe("SplitCoordinator, a chat about to move", () => {
  test("does not split while a move or finish waits for its turn to end", async () => {
    leavingChats.add("c1");
    const splits = new Tracked(deps());
    expect((await splits.call("c1", parts)).result).toContain("moves to another folder");
    expect(asked).toHaveLength(0);
  });

  test("a late yes, after the turn that asked was stopped, starts nothing", async () => {
    const turn = new AbortController();
    pending.set("c1", turn);
    const splits = new Tracked(
      deps({
        confirm: async () => {
          turn.abort();
          await Bun.sleep(50);
          return true;
        },
      }),
    );
    expect((await splits.call("c1", parts)).result).toContain("did not want this split");
    expect(splits.running("c1")).toBe(false);
  });
});

describe("SplitCoordinator, from the main checkout", () => {
  test("branches from the main checkout and merges back into its checked-out branch", async () => {
    chat({ id: "c2", folderId: "main", cwd: repo });
    const splits = new Tracked(deps());
    expect((await splits.call("c2", parts)).isError).toBeUndefined();
    // The card names the branch the parts merge into.
    expect(asked[0]?.zomfySplitFacts).toEqual({ mergeInto: "main" });
    expect(await reported()).toContain("2 merged");
    expect(await readFile(join(repo, "hello.txt"), "utf8")).toBe("Greeting\n");
    expect(await git(repo, ["log", "main", "--format=%s"])).toContain('Merge part "Farewell" (split_work)');
    // The chat's worktree branch is untouched.
    expect(await git(repo, ["log", "me/chat", "--format=%s"])).not.toContain("split_work");
  });

  test("refuses over uncommitted changes, telling the chat to commit only its own", async () => {
    chat({ id: "c2", folderId: "main", cwd: repo });
    await writeFile(join(repo, "a.txt"), "the person's edit\n");
    const splits = new Tracked(deps());
    const refused = await splits.call("c2", parts);
    expect(refused.isError).toBe(true);
    expect(refused.result).toContain("only changes you made yourself, and ask the person about any others");
    expect(asked).toHaveLength(0);
  });

  test("merges nothing over the person's edits left after the commit turn, and says to ask them", async () => {
    chat({ id: "c2", folderId: "main", cwd: repo });
    // The person edits a tracked file in the main checkout while the parts run; the chat's commit turn leaves it.
    helperWork = async (title, cwd) => {
      await writeFile(join(repo, "a.txt"), "the person's edit\n");
      await commit(cwd, file(title), `${title}\n`);
      return "";
    };
    const splits = new Tracked(deps());
    await splits.call("c2", parts);
    await until(() => turns.some((t) => t.text.includes("Report:")));
    const report = turns.find((t) => t.text.includes("Report:"))!.text;
    expect(turns[0]!.text).toContain("Commit the changes you made, and only those");
    expect(report).toContain("0 merged");
    expect(report).toContain("ask the person when to merge");
    expect(await readFile(join(repo, "a.txt"), "utf8")).toBe("the person's edit\n");
  });
});

describe("SplitCoordinator, in a folder that is not a git repository", () => {
  let plain: string;
  const env = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };

  beforeEach(async () => {
    // Git here reads no one's own settings: an empty global config, no system one.
    const globalConfig = join(root, "gitconfig");
    await writeFile(globalConfig, "");
    process.env.GIT_CONFIG_GLOBAL = globalConfig;
    process.env.GIT_CONFIG_NOSYSTEM = "1";
    plain = join(root, "plain");
    await mkdir(join(plain, "node_modules", "dep"), { recursive: true });
    await writeFile(join(plain, "a.txt"), "one\n");
    await writeFile(join(plain, ".env"), "SECRET=1\n");
    await writeFile(join(plain, "node_modules", "dep", "index.js"), "x\n");
    theProject = { id: "p", name: "plain", path: plain, kind: "folder" };
    folders.set("plain", { id: "plain", projectId: "p", name: "plain", path: plain, branch: null, isPrimary: true, createdAt: 0 });
    chat({ id: "c3", folderId: "plain", cwd: plain });
  });

  afterEach(() => {
    for (const [key, value] of [
      ["GIT_CONFIG_GLOBAL", env.global],
      ["GIT_CONFIG_NOSYSTEM", env.nosystem],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("makes it a git repository once the person approves, then splits and merges into it", async () => {
    // Each part's helper sees the folder's .env, which git ignores.
    const envSeen: boolean[] = [];
    helperWork = async (title, cwd) => {
      envSeen.push(existsSync(join(cwd, ".env")));
      await commit(cwd, file(title), `${title}\n`);
      return "";
    };
    const splits = new Tracked(deps());
    expect((await splits.call("c3", parts)).isError).toBeUndefined();
    expect(asked[0]?.zomfySplitFacts).toEqual({ mergeInto: "main", newRepository: { leftOut: [] } });
    const report = await reported();
    expect(report).toContain(`Zomfy made ${plain} a git repository on branch main`);
    expect(report).toContain("2 merged");
    expect(theProject.kind).toBe("git");
    expect(theProject.newThreadWorktrees).toBe(false);
    const tracked = await git(plain, ["ls-files"]);
    expect(tracked.split("\n").sort()).toEqual([".gitignore", "a.txt", "bye.txt", "hello.txt"]);
    expect(envSeen).toEqual([true, true]);
  });

  test("a declined card leaves the folder as it was", async () => {
    agrees = false;
    const splits = new Tracked(deps());
    expect((await splits.call("c3", parts)).result).toContain("did not want this split");
    expect(existsSync(join(plain, ".git"))).toBe(false);
    expect(existsSync(join(plain, ".gitignore"))).toBe(false);
    expect(theProject.kind).toBe("folder");
  });

  test("refuses a folder that holds a repository, without changing it", async () => {
    await git(root, ["init", "-q", join(plain, "inner")]);
    const splits = new Tracked(deps());
    const refused = await splits.call("c3", parts);
    expect(refused.isError).toBe(true);
    expect(refused.result).toContain("holds git repositories of its own (inner)");
    expect(asked).toHaveLength(0);
    expect(existsSync(join(plain, ".git"))).toBe(false);
  });

  test("a restart during the setup is reported, and the next split finishes the setup", async () => {
    // Cut short after git init: no first commit yet.
    await git(plain, ["init", "-q", "-b", "main"]);
    await writeFile(
      storePath,
      JSON.stringify({ running: [{ sessionId: "c3", parentPath: plain, titles: ["Greeting", "Farewell"], startedAt: 0, settingUp: true, worktrees: [] }], kept: [], helpers: [] }),
    );
    const splits = new Tracked(deps());
    await splits.recover();
    await until(() => turns.length > 0);
    expect(turns[0]!.text).toContain("making your folder a git repository");
    turns = [];
    expect((await splits.call("c3", parts)).isError).toBeUndefined();
    expect(await reported()).toContain("2 merged");
    expect(theProject.kind).toBe("git");
    expect((await git(plain, ["log", "--format=%s"])).split("\n")).toContain("First commit, made by Zomfy to split work");
  });
});

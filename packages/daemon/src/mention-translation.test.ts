import { describe, expect, test } from "bun:test";
import type * as acp from "@agentclientprotocol/sdk";
import { mentionLink } from "@zomfy/protocol";
import { CODEX_SKILL_META, normalizeMentionLinks, skillsNamed, translateMentions } from "./mention-translation.ts";
import { expandThreadMentions, type MentionLookup } from "./thread-mentions.ts";

// docs/specs/mention-sigils.md

const CWD = process.platform === "win32" ? "C:\\work\\app" : "/work/app";
const review = mentionLink("skill", "code-review", "code-review");
const docs = mentionLink("skill", "okf-generate", "okf-generate");
const file = mentionLink("file", "src/my app.ts", "my app.ts");
const folder = mentionLink("folder", "docs/specs", "specs");
const files = new Map([["code-review", "/skills/code-review/SKILL.md"]]);
const text = (t: string): acp.ContentBlock[] => [{ type: "text", text: t }];
const only = (blocks: acp.ContentBlock[]) => (blocks[0] as { text: string }).text;

describe("Claude", () => {
  test("the first skill leads as /name; others are followed by their SKILL.md", () => {
    const out = translateMentions(text(`${review} this, then ${docs} and see ${file}`), { agent: "claude", cwd: CWD, skillFiles: files });
    expect(only(out)).toBe(
      "/code-review `code-review` this, then `okf-generate` (skill) and see @\"src/my app.ts\"\n\nAlso use the `okf-generate` skill.",
    );
    expect(out).toHaveLength(1);
  });

  test("a message that starts with a command keeps it; skills become instructions", () => {
    const out = translateMentions(text(`/compact then ${review} on ${folder}`), { agent: "claude", cwd: CWD, skillFiles: files });
    expect(only(out)).toBe(
      "/compact then `code-review` (skill) on @docs/specs\n\nAlso follow the `code-review` skill: read its instructions at `/skills/code-review/SKILL.md` and follow them.",
    );
  });
});

describe("Codex", () => {
  test("a skill is $name plus the app-server skill item; a file is its path", () => {
    const out = translateMentions(text(`${review} ${file}`), { agent: "codex", cwd: CWD, skillFiles: files });
    expect(only(out)).toBe("$code-review `src/my app.ts`");
    expect(out[1]).toMatchObject({ type: "resource_link", name: "code-review", _meta: { [CODEX_SKILL_META]: { name: "code-review", path: "/skills/code-review/SKILL.md" } } });
  });

  test("a skill whose SKILL.md was not found is text only", () => {
    expect(translateMentions(text(docs), { agent: "codex", cwd: CWD })).toEqual(text("$okf-generate"));
  });
});

describe("ACP agents", () => {
  test("a skill is /name; a file is its path plus a resource_link", () => {
    const out = translateMentions(text(`${review} ${file}`), { agent: "acp", cwd: CWD, skillFiles: files });
    expect(only(out)).toBe("/code-review `src/my app.ts`");
    expect(out[1]).toMatchObject({ type: "resource_link", name: "my app.ts" });
    expect((out[1] as { uri: string }).uri).toMatch(/^file:\/\/.*src\/my%20app\.ts$/);
  });
});

test("a prompt without links is left as it is", () => {
  const prompt = text("plain /x @y $5");
  expect(translateMentions(prompt, { agent: "claude", cwd: CWD })).toBe(prompt);
  expect(skillsNamed(text(`${review} ${review} ${docs}`))).toEqual(["code-review", "okf-generate"]);
});

describe("# things", () => {
  const lookup: MentionLookup = {
    projectPath: () => null,
    threadLastReply: async () => null,
    worktree: (id) => (id === "ws-1" ? { name: "feat-x", path: "/trees/feat-x", branch: "feat/x" } : null),
    branchWorktree: (branch) => (branch === "feat/x" ? { name: "feat-x", path: "/trees/feat-x" } : null),
  };

  test("become the tokens the daemon expands, the same for every agent", () => {
    expect(normalizeMentionLinks(`see ${mentionLink("thread", "t-1", "Fix #2")} and ${mentionLink("mcp", "github", "github")} ${file}`)).toBe(
      `see @thread:Fix%20%232#t-1 and @mcp:github ${file}`,
    );
  });

  test("a worktree gives its folder and branch; a branch the worktree that has it", async () => {
    const prompt = normalizeMentionLinks(
      `${mentionLink("worktree", "ws-1", "feat-x")} ${mentionLink("branch", "feat/x", "feat/x")} ${mentionLink("branch", "main", "main")} ${mentionLink("worktree", "gone", "old")}`,
    );
    expect(await expandThreadMentions(prompt, lookup)).toBe(
      [
        "`feat-x` (worktree) `feat/x` (branch) `main` (branch) `old` (worktree)",
        "",
        "Worktree `feat-x`: its folder on this host is `/trees/feat-x`, on branch `feat/x`.",
        "Worktree `old` is not on this host.",
        "Branch `feat/x` is checked out in worktree `feat-x` at `/trees/feat-x`.",
        "Branch `main` is not checked out in any worktree of this project.",
      ].join("\n"),
    );
  });
});

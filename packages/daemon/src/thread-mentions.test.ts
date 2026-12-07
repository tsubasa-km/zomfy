import { describe, expect, test } from "bun:test";
import type * as acp from "@agentclientprotocol/sdk";
import {
  THREAD_EXCERPT_CHARS,
  expandThreadMentions,
  expandThreadMentionsInPrompt,
  lastReply,
  mentionsSidebar,
  threadExcerpt,
  type MentionLookup,
} from "./thread-mentions.ts";
import { expandMcpMentions } from "./mcp-mentions.ts";

// docs/specs/thread-and-project-mentions.md

const ID = "6f1c2a9e-1111-4222-8333-944455556666";

const lookup = (replies: Record<string, string | null> = {}): MentionLookup => ({
  projectPath: (name) => (name === "acp harness" ? "C:\\dev\\acp-harness" : null),
  threadLastReply: async (id) => replies[id] ?? null,
});

describe("project mentions", () => {
  test("a project set up here gives its folder on this host", async () => {
    expect(await expandThreadMentions("Compare with @project:acp%20harness please", lookup())).toBe(
      "Compare with `acp harness` (project) please\n\nProject `acp harness`: its folder on this host is `C:\\dev\\acp-harness`.",
    );
  });

  test("a project not set up here says so", async () => {
    expect(await expandThreadMentions("@project:elsewhere", lookup())).toBe(
      "`elsewhere` (project)\n\nProject `elsewhere` is not set up on this host.",
    );
  });
});

describe("thread mentions", () => {
  test("a thread on this host comes with its id, read_session and its last reply", async () => {
    const text = await expandThreadMentions(`See @thread:Fix%20the%20%23build#${ID} first`, lookup({ [ID]: "Done:\n the build passes." }));
    expect(text).toBe(
      "See `Fix the #build` (thread) first\n\n" +
        `Thread \`Fix the #build\` is the Zomfy session \`${ID}\`; read it with the harness read_session tool. Its last reply: "Done: the build passes."`,
    );
  });

  test("a thread elsewhere gets no excerpt", async () => {
    expect(await expandThreadMentions(`@thread:Other#${ID}`, lookup())).toBe(
      `\`Other\` (thread)\n\nThread \`Other\` is the Zomfy session \`${ID}\`; read it with the harness read_session tool.`,
    );
  });

  test("one line per distinct mention, in order, and invalid encoding left as typed", async () => {
    const text = await expandThreadMentions(`@project:x @thread:T#${ID} @project:x @thread:T#${ID} @project:%E0%A4%A`, lookup());
    expect(text.split("\n\n")[0]).toBe("`x` (project) `T` (thread) `x` (project) `T` (thread) @project:%E0%A4%A");
    expect(text.split("\n\n")[1]!.split("\n")).toHaveLength(2);
  });

  test("text without mentions, and non-text blocks, stay as they were", async () => {
    const prompt: acp.ContentBlock[] = [
      { type: "text", text: "mail me@project:x" },
      { type: "image", data: "", mimeType: "image/png" },
    ];
    expect(await expandThreadMentionsInPrompt(prompt, lookup())).toBe(prompt);
    expect(mentionsSidebar(prompt)).toBe(false);
    expect(mentionsSidebar([{ type: "text", text: `hi @thread:T#${ID}` }])).toBe(true);
  });

  test("its lines come before the @mcp: instructions", async () => {
    const text = expandMcpMentions(await expandThreadMentions("@project:x with @mcp:github", lookup()), "other");
    expect(text.indexOf("Project `x`")).toBeLessThan(text.indexOf("Use the `github`"));
  });
});

describe("the thread's last reply", () => {
  test("is the agent's text after the last prompt", () => {
    const updates = [
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "one" } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "first answer" } },
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "two" } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "second " } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "answer" } },
    ] as acp.SessionUpdate[];
    expect(lastReply(updates)).toBe("second answer");
    expect(lastReply(updates.slice(0, 3))).toBeNull();
    const read = { sessionUpdate: "tool_call", toolCallId: "t", title: "Read" } as acp.SessionUpdate;
    const steps = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "```next-steps\nyou: Merge it\n```" } } as acp.SessionUpdate;
    expect(lastReply([...updates, read, steps])).toBe("second answer");
  });

  test("is cut to the excerpt's length", () => {
    const excerpt = threadExcerpt("a".repeat(1000))!;
    expect(excerpt).toHaveLength(THREAD_EXCERPT_CHARS);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(threadExcerpt("  ")).toBeNull();
  });
});

// docs/specs/workflows-in-chat.md
describe("workflow and run mentions", () => {
  const RUN = "019997f1-7895-48c8-a185-8fca7f58773c";
  const withRun = (run: Awaited<ReturnType<NonNullable<MentionLookup["run"]>>>): MentionLookup => ({ ...lookup(), run: async () => run });

  test("a workflow names its id and the tools that use it", async () => {
    expect(await expandThreadMentions("Run @workflow:%E7%A7%BB%E6%A4%8D%E3%83%AB%E3%83%BC%E3%83%97:%20%E5%85%B1%E9%80%9A#wf-1 again", lookup())).toBe(
      "Run `移植ループ: 共通` (workflow) again\n\nWorkflow `移植ループ: 共通` is workflow `wf-1` of this project; list_workflows with includeGraph shows its steps, run_workflow starts it.",
    );
  });

  test("a run on this host says its state, its step and what it waits for", async () => {
    const text = await expandThreadMentions(
      `What about @run:Lane%20D#${RUN} ?`,
      withRun({ status: "waiting", step: "Ask the person", waitingFor: "Stop\n the full test run?" }),
    );
    expect(text).toBe(
      `What about \`Lane D\` (workflow run) ?\n\nRun \`${RUN}\` of workflow \`Lane D\`: waiting, on step \`Ask the person\`, waiting for: "Stop the full test run?"; read it with the harness get_workflow_run tool.`,
    );
  });

  test("a run not known here still names its id", async () => {
    expect(await expandThreadMentions(`@run:Lane%20D#${RUN}`, withRun(null))).toBe(
      `\`Lane D\` (workflow run)\n\nRun \`${RUN}\` of workflow \`Lane D\`; read it with the harness get_workflow_run tool.`,
    );
  });

  test("the prompt is looked at only when it holds one", () => {
    expect(mentionsSidebar([{ type: "text", text: `see @run:x#${RUN}` }])).toBe(true);
    expect(mentionsSidebar([{ type: "text", text: "see @workflow:x#a" }])).toBe(true);
    expect(mentionsSidebar([{ type: "text", text: "mail me@run.example" }])).toBe(false);
  });
});

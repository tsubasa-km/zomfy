import type * as acp from "@agentclientprotocol/sdk";
import { basename, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeMentionName, parseMentionLinks, type MentionLinkMatch } from "@zomfy/protocol";

// The canonical mention `[label](zomfy://<kind>/<ref>)` (docs/specs/mention-sigils.md) is what the
// transcript keeps. Before a prompt goes to an agent, Zomfy things and connectors become the older
// tokens the daemon already expands into context (the same for every agent), and skills and files
// become what each agent understands.

export type MentionAgent = "claude" | "codex" | "acp";
type TextBlock = Extract<acp.ContentBlock, { type: "text" }>;

/** Put on a resource_link block that stands for a Codex skill input item; codex-app-server.ts reads it. */
export const CODEX_SKILL_META = "zomfy/codexSkill";

/** `#` things and connectors as the tokens thread-mentions.ts and mcp-mentions.ts expand. */
export function normalizeMentionLinks(text: string): string {
  const links = parseMentionLinks(text);
  if (links.length === 0) return text;
  let out = "";
  let at = 0;
  for (const link of links) {
    const token = legacyToken(link);
    if (token === null) continue;
    out += text.slice(at, link.from) + token;
    at = link.to;
  }
  return out + text.slice(at);
}

function legacyToken({ kind, ref, label }: MentionLinkMatch): string | null {
  switch (kind) {
    case "thread":
      return `@thread:${encodeMentionName(label)}#${ref}`;
    case "project":
      return `@project:${encodeMentionName(ref)}`;
    case "workflow":
      return `@workflow:${encodeMentionName(label)}#${ref}`;
    case "run":
      return `@run:${encodeMentionName(label)}#${ref}`;
    case "worktree":
      return `@worktree:${encodeMentionName(label)}#${ref}`;
    case "branch":
      return `@branch:${encodeMentionName(ref)}`;
    case "mcp":
      return `@mcp:${encodeMentionName(ref)}`;
    default:
      return null;
  }
}

/** Whether a prompt holds a canonical mention, so it is looked at only then. */
export function holdsMentionLinks(prompt: acp.ContentBlock[]): boolean {
  return prompt.some((b) => b.type === "text" && b.text.includes("](zomfy://"));
}

/** Every skill a prompt names with a canonical link, so their SKILL.md can be looked up first. */
export function skillsNamed(prompt: acp.ContentBlock[]): string[] {
  const names = new Set<string>();
  for (const block of prompt) {
    if (block.type !== "text") continue;
    for (const link of parseMentionLinks(block.text)) if (link.kind === "skill") names.add(link.ref);
  }
  return [...names];
}

export interface TranslateOptions {
  agent: MentionAgent;
  /** The chat's folder: file mentions are written from it. */
  cwd: string;
  /** SKILL.md paths of the named skills that were found. */
  skillFiles?: ReadonlyMap<string, string>;
}

const quotedPath = (path: string) => (/\s/.test(path) ? `"${path}"` : path);

/** The prompt with skill and file mentions in the agent's own form (the table in mention-sigils.md). */
export function translateMentions(prompt: acp.ContentBlock[], { agent, cwd, skillFiles = new Map() }: TranslateOptions): acp.ContentBlock[] {
  if (!holdsMentionLinks(prompt)) return prompt;
  const extra: acp.ContentBlock[] = [];
  const lines: string[] = [];
  // Claude expands one skill, at the very start of the message, unless it already starts with a command.
  const firstText = prompt.find((b): b is TextBlock => b.type === "text");
  let leadingSkill: string | null = null;
  if (agent === "claude" && firstText && !/^\s*\//.test(firstText.text)) {
    leadingSkill = parseMentionLinks(firstText.text).find((l) => l.kind === "skill")?.ref ?? null;
  }
  const linked = new Set<string>();
  const out = prompt.map((block): acp.ContentBlock => {
    if (block.type !== "text") return block;
    const links = parseMentionLinks(block.text).filter((l) => l.kind === "skill" || l.kind === "file" || l.kind === "folder");
    if (links.length === 0) return block;
    let text = "";
    let at = 0;
    for (const link of links) {
      text += block.text.slice(at, link.from) + spell(link);
      at = link.to;
    }
    text += block.text.slice(at);
    if (block === firstText && leadingSkill) text = `/${leadingSkill} ${text}`;
    return { ...block, text };
  });

  function spell(link: MentionLinkMatch): string {
    const { kind, ref } = link;
    if (kind === "skill") {
      const file = skillFiles.get(ref) ?? null;
      if (agent === "codex") {
        if (file && !linked.has(`skill:${ref}`)) {
          linked.add(`skill:${ref}`);
          extra.push({ type: "resource_link", uri: pathToFileURL(file).href, name: ref, _meta: { [CODEX_SKILL_META]: { name: ref, path: file } } });
        }
        return `$${ref}`;
      }
      if (agent === "acp") return `/${ref}`;
      if (ref === leadingSkill) return `\`${ref}\``;
      if (!linked.has(`skill:${ref}`)) {
        linked.add(`skill:${ref}`);
        lines.push(
          file
            ? `Also follow the \`${ref}\` skill: read its instructions at \`${file}\` and follow them.`
            : `Also use the \`${ref}\` skill.`,
        );
      }
      return `\`${ref}\` (skill)`;
    }
    // A file or a folder, written from the chat's folder.
    if (agent === "claude") return `@${quotedPath(ref)}`;
    if (agent === "acp" && !linked.has(`file:${ref}`)) {
      linked.add(`file:${ref}`);
      const absolute = isAbsolute(ref) ? ref : join(cwd, ref);
      extra.push({ type: "resource_link", uri: pathToFileURL(absolute).href, name: basename(ref) || ref });
    }
    return `\`${ref}\``;
  }

  if (lines.length > 0) {
    const last = out.findLastIndex((b) => b.type === "text");
    const block = out[last] as TextBlock;
    out[last] = { ...block, text: `${block.text}\n\n${lines.join("\n")}` };
  }
  return [...out, ...extra];
}

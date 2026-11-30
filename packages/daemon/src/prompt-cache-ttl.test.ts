import { describe, expect, test } from "bun:test";
import {
  CODEX_CACHE_TTL_MS,
  FIVE_MINUTES_MS,
  ONE_HOUR_MS,
  cacheTtlOverrideMs,
  claudeCallCacheTtlMs,
  claudeConfiguredCacheTtlMs,
  promptCacheTtlMs,
} from "./prompt-cache-ttl.ts";

describe("claudeCallCacheTtlMs", () => {
  test("an hour when the call wrote the 1h cache", () => {
    expect(claudeCallCacheTtlMs({ cache_creation: { ephemeral_1h_input_tokens: 1200, ephemeral_5m_input_tokens: 0 } })).toBe(ONE_HOUR_MS);
  });
  test("five minutes when it wrote only the 5m cache", () => {
    expect(claudeCallCacheTtlMs({ cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 800 } })).toBe(FIVE_MINUTES_MS);
  });
  test("nothing when it wrote no cache, so the last known TTL holds", () => {
    expect(claudeCallCacheTtlMs({ cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 } })).toBeNull();
    expect(claudeCallCacheTtlMs({ cache_creation: null })).toBeNull();
    expect(claudeCallCacheTtlMs({})).toBeNull();
    expect(claudeCallCacheTtlMs(undefined)).toBeNull();
  });
});

describe("claudeConfiguredCacheTtlMs", () => {
  test("five minutes by default", () => {
    expect(claudeConfiguredCacheTtlMs({})).toBe(FIVE_MINUTES_MS);
  });
  test("follows Claude Code's variables, FORCE_PROMPT_CACHING_5M first", () => {
    expect(claudeConfiguredCacheTtlMs({ CLAUDE_CODE_PROMPT_CACHE_TTL: "1h" })).toBe(ONE_HOUR_MS);
    expect(claudeConfiguredCacheTtlMs({ ENABLE_PROMPT_CACHING_1H: "1" })).toBe(ONE_HOUR_MS);
    expect(claudeConfiguredCacheTtlMs({ ENABLE_PROMPT_CACHING_1H: "1", CLAUDE_CODE_PROMPT_CACHE_TTL: "5m" })).toBe(FIVE_MINUTES_MS);
    expect(claudeConfiguredCacheTtlMs({ FORCE_PROMPT_CACHING_5M: "1", CLAUDE_CODE_PROMPT_CACHE_TTL: "1h" })).toBe(FIVE_MINUTES_MS);
  });
});

describe("promptCacheTtlMs", () => {
  test("Claude takes the measured TTL over the configured one", () => {
    expect(promptCacheTtlMs("claude", ONE_HOUR_MS, {})).toBe(ONE_HOUR_MS);
    expect(promptCacheTtlMs(undefined, FIVE_MINUTES_MS, { ENABLE_PROMPT_CACHING_1H: "1" })).toBe(FIVE_MINUTES_MS);
    expect(promptCacheTtlMs("claude", null, { ENABLE_PROMPT_CACHING_1H: "1" })).toBe(ONE_HOUR_MS);
  });
  test("Codex keeps OpenAI's 30 minutes; other agents Claude's default", () => {
    expect(promptCacheTtlMs("codex", ONE_HOUR_MS, {})).toBe(CODEX_CACHE_TTL_MS);
    expect(promptCacheTtlMs("gemini", null, { ENABLE_PROMPT_CACHING_1H: "1" })).toBe(FIVE_MINUTES_MS);
  });
  test("ZOMFY_PROMPT_CACHE_TTL_MS replaces every TTL", () => {
    expect(promptCacheTtlMs("claude", ONE_HOUR_MS, { ZOMFY_PROMPT_CACHE_TTL_MS: "20000" })).toBe(20_000);
    expect(promptCacheTtlMs("codex", null, { ZOMFY_PROMPT_CACHE_TTL_MS: "20000" })).toBe(20_000);
  });
  test("an invalid override is ignored", () => {
    expect(cacheTtlOverrideMs({ ZOMFY_PROMPT_CACHE_TTL_MS: "soon" })).toBeNull();
    expect(cacheTtlOverrideMs({ ZOMFY_PROMPT_CACHE_TTL_MS: "-5" })).toBeNull();
    expect(cacheTtlOverrideMs({})).toBeNull();
  });
});

import type { ChatAgentId } from "@zomfy/protocol";

// How long an agent's prompt cache stays warm after its last model call, so the waiting glow stops
// when a reply would cost a cold start (docs/specs/composer-waiting-glow.md, "The TTL per agent").

export const FIVE_MINUTES_MS = 5 * 60_000;
export const ONE_HOUR_MS = 60 * 60_000;
/** OpenAI's documented minimum cache lifetime for current models (`prompt_cache_options.ttl` "30m"). */
export const CODEX_CACHE_TTL_MS = 30 * 60_000;

/** The part of an Anthropic message's usage that says which cache the call wrote. */
export interface CacheCreationUsage {
  cache_creation?: { ephemeral_1h_input_tokens?: number | null; ephemeral_5m_input_tokens?: number | null } | null;
}

/** The TTL a Claude call's cache write had; null when it wrote no cache (the last known TTL holds). */
export function claudeCallCacheTtlMs(usage: CacheCreationUsage | null | undefined): number | null {
  const created = usage?.cache_creation;
  if (!created) return null;
  if ((created.ephemeral_1h_input_tokens ?? 0) > 0) return ONE_HOUR_MS;
  if ((created.ephemeral_5m_input_tokens ?? 0) > 0) return FIVE_MINUTES_MS;
  return null;
}

/** Claude Code's main-conversation TTL from its environment, before any call was measured. */
export function claudeConfiguredCacheTtlMs(env: Record<string, string | undefined>): number {
  if (env.FORCE_PROMPT_CACHING_5M) return FIVE_MINUTES_MS;
  const set = env.CLAUDE_CODE_PROMPT_CACHE_TTL;
  if (set === "1h") return ONE_HOUR_MS;
  if (set === "5m") return FIVE_MINUTES_MS;
  if (env.ENABLE_PROMPT_CACHING_1H) return ONE_HOUR_MS;
  return FIVE_MINUTES_MS;
}

/** `ZOMFY_PROMPT_CACHE_TTL_MS`, which replaces every TTL (tests and previews); null when unset or invalid. */
export function cacheTtlOverrideMs(env: Record<string, string | undefined>): number | null {
  const raw = env.ZOMFY_PROMPT_CACHE_TTL_MS;
  if (!raw) return null;
  const ms = Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/**
 * The chat's cache TTL: the override, else for Claude the TTL its last cache write had (or its
 * configured one), for Codex OpenAI's, for any other agent Claude's default.
 */
export function promptCacheTtlMs(
  agent: ChatAgentId | undefined,
  measuredMs: number | null | undefined,
  env: Record<string, string | undefined>,
): number {
  const override = cacheTtlOverrideMs(env);
  if (override !== null) return override;
  if (agent === undefined || agent === "claude") return measuredMs ?? claudeConfiguredCacheTtlMs(env);
  if (agent === "codex") return CODEX_CACHE_TTL_MS;
  return FIVE_MINUTES_MS;
}

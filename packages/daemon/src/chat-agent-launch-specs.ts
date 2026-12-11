import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  CHAT_AGENT_IDS,
  chatAgentHomepage,
  chatAgentLabel,
  isGuardedChatAgent,
  type ChatAgentId,
  type ChatAgentInfo,
  type ChatAgentModelChoice,
  type CodexConnection,
  type ThreadModelOptions
} from '@zomfy/protocol'
import { chatAgentLaunch, type ChatAgentLaunch } from './chat-agent-launch-settings.ts'
import { hostPath } from './user-environment.ts'
import { resolveClaudeExecutable } from './claude-executable.ts'
import { log } from './log.ts'
import { agentUpdate, checkAgentUpdates, type NpmPackage } from './chat-agent-updates.ts'
import { spawnEnvironment } from './user-environment.ts'

// How each external agent serves ACP, as data (Orca's acp-launch-specs.ts). An argument list with
// a probe is only used when the installed CLI's help names it: ACP flags were renamed between
// releases (`--experimental-acp` → `--acp`), so the daemon asks the CLI instead of assuming.

interface AcpLaunch {
  args: string[]
  probe?: { args: string[]; pattern: RegExp }
}

interface AcpLaunchSpec {
  agent: Exclude<ChatAgentId, 'claude'>
  command: string
  /** Spellings of the same binary, most specific first, for agents whose name differs by platform
   *  (Command Code: `cmdc` on native Windows, `cmd` elsewhere). Defaults to `command`. */
  commands?: () => readonly string[]
  /** A CLI whose ACP server ships separately: installed without `command`, the adapter is missing. */
  adapter?: { cli: string; hint: string; url: string }
  /** The npm packages a global npm install of the agent consists of, for the update check. Other
   *  installs (Homebrew, native installers) are left alone. */
  npm?: NpmPackage[]
  launches: AcpLaunch[]
  /** Laid over the agent's environment before the user's own variables. */
  env: Record<string, string>
  accountVariable: string | null
}

const ACP_FLAG_LAUNCHES: AcpLaunch[] = [
  { args: ['--acp'], probe: { args: ['--help'], pattern: /--acp\b/ } },
  { args: ['--experimental-acp'], probe: { args: ['--help'], pattern: /--experimental-acp\b/ } }
]
const ACP_SUBCOMMAND_LAUNCH: AcpLaunch = { args: ['acp'], probe: { args: ['--help'], pattern: /^\s+acp\b/m } }

/** Command Code's `--help` lists the subcommand as its own line (`cmd acp  Run as an ACP agent…`,
 *  1.96.1), which the generic subcommand probe above misses. */
export const COMMAND_CODE_ACP_PROBE = /\bacp\b[^\n]*ACP agent\b/

/** The names the command-code npm package installs one program under, most specific first for the
 *  host: bare `cmd` is cmd.exe on native Windows, so there `cmdc` leads (commandcode.ai/docs/windows). */
export function commandCodeBinaries(platform: string): readonly string[] {
  return platform === 'win32' ? ['cmdc', 'command-code', 'commandcode'] : ['cmd', 'command-code', 'commandcode']
}

export interface CommandCodeModelList {
  models: ChatAgentModelChoice[]
  catalogDefaultId: string | null
}

/**
 * `cmd --list-models` rows: the id padded to a column, then its description, grouped under vendor
 * headings (which never have the two-space column gap, so they do not match). `(default)` at the
 * end of a description marks the catalog default.
 */
export function parseCommandCodeModelList(text: string): CommandCodeModelList {
  const models: ChatAgentModelChoice[] = []
  let catalogDefaultId: string | null = null
  for (const line of text.split(/\r?\n/)) {
    // The rows end at the footer (`Pass the full id…`, then `Docs:` and the headless-only
    // decision models, which cannot drive a chat).
    if (/^Docs:\s/.test(line) || /^Pass the full id/.test(line)) break
    const match = /^(\S+)\s{2,}(.*\S)\s*$/.exec(line)
    if (!match) continue
    const id = match[1]
    const rawDescription = match[2]
    if (!id || !rawDescription || id.endsWith(':')) continue
    if (!/^[A-Za-z0-9][\w.\-/:+]*$/.test(id)) continue
    const isDefault = /\s\(default\)$/.test(rawDescription)
    const description = rawDescription.replace(/\s*\(default\)$/, '').trim()
    models.push({ id, name: id, description: description || null })
    if (isDefault) catalogDefaultId = id
  }
  return { models, catalogDefaultId }
}

/**
 * The list's id for a model spelled the ways Command Code accepts (`-m` matching is
 * case-insensitive and takes the name after the last `/`): an exact, case-insensitive or unique
 * short match, else null.
 */
export function canonicalCommandCodeModelId(value: string, models: ChatAgentModelChoice[]): string | null {
  const wanted = value.trim()
  if (!wanted) return null
  const exact = models.find((model) => model.id === wanted)
  if (exact) return exact.id
  const lowered = wanted.toLowerCase()
  const insensitive = models.filter((model) => model.id.toLowerCase() === lowered)
  const insensitiveOnly = insensitive.length === 1 ? insensitive[0] : undefined
  if (insensitiveOnly) return insensitiveOnly.id
  const short = models.filter((model) => model.id.toLowerCase().endsWith(`/${lowered}`))
  const shortOnly = short.length === 1 ? short[0] : undefined
  return shortOnly?.id ?? null
}

/**
 * Command Code's effective default model from its `config get model` answer (the configured
 * model, or the catalog default when none is set), canonicalized against the list.
 */
export function resolveCommandCodeDefaultModel(
  configValue: string | null,
  list: CommandCodeModelList
): string | null {
  if (configValue) {
    const canonical = canonicalCommandCodeModelId(configValue, list.models)
    if (canonical) return canonical
  }
  return list.catalogDefaultId
}

export interface CommandCodeModels {
  models: ChatAgentModelChoice[]
  /** Command Code's effective default on this host: its config's model, else the catalog default. */
  effectiveDefaultModel: string | null
}

/**
 * The models this host's Command Code offers and its effective default, from `--list-models` and
 * `config get model` through the resolved binary (the custom command's program included). Both
 * run signed out and create no session; the help-probe cache holds them between calls.
 */
export async function commandCodeModels(launch: ChatAgentLaunch): Promise<CommandCodeModels> {
  const empty: CommandCodeModels = { models: [], effectiveDefaultModel: null }
  const spec = SPECS.find((candidate) => candidate.agent === 'command-code')
  if (!spec) return empty
  const PATH = await hostPath()
  let base: string[] | null = null
  if (launch.command) {
    const [program = ''] = splitCommand(launch.command)
    const found = program ? Bun.which(program, { PATH }) : null
    if (found) base = await resolveShim(found)
  } else {
    for (const candidate of spec.commands?.() ?? [spec.command]) {
      const found = Bun.which(candidate, { PATH })
      if (found) {
        base = await resolveShim(found)
        break
      }
    }
  }
  if (!base) return empty
  const list = parseCommandCodeModelList(await helpText(base, ['--list-models']))
  if (!list.models.length) return empty
  const configured = (await helpText(base, ['config', 'get', 'model'])).split(/\r?\n/)[0]?.trim() || null
  return { models: list.models, effectiveDefaultModel: resolveCommandCodeDefaultModel(configured, list) }
}

/**
 * The initial model options a new Command Code thread starts with, from the host's stored default:
 * none when nothing is stored, when the stored id is not in the host's list, or when it is
 * Command Code's own effective default (the session starts there anyway, and its offered choices
 * need not include that id).
 */
export function commandCodeThreadOptions(
  storedDefault: string | undefined,
  probe: CommandCodeModels
): ThreadModelOptions | undefined {
  if (!storedDefault) return undefined
  const wanted = canonicalCommandCodeModelId(storedDefault, probe.models)
  return wanted && wanted !== probe.effectiveDefaultModel ? { model: wanted, effort: null } : undefined
}

const SPECS: AcpLaunchSpec[] = [
  {
    agent: 'codex',
    command: 'codex-acp',
    adapter: {
      cli: 'codex',
      hint: 'Codex is installed, but its chats also need the ACP adapter `codex-acp`',
      url: 'https://github.com/agentclientprotocol/codex-acp'
    },
    npm: [
      { name: '@openai/codex', bin: 'codex' },
      { name: '@agentclientprotocol/codex-acp', bin: 'codex-acp' }
    ],
    launches: [{ args: [] }],
    env: {},
    accountVariable: 'CODEX_HOME'
  },
  {
    agent: 'opencode',
    command: 'opencode',
    // `opencode acp` on both the 1.x and 2.x lines (Orca's recorded launches).
    launches: [{ args: ['acp'] }],
    // Orca's: ACP sessions report this client, and no question tool, which the chat has no form for.
    env: { OPENCODE_CLIENT: 'acp', OPENCODE_ENABLE_QUESTION_TOOL: 'false' },
    npm: [{ name: 'opencode-ai', bin: 'opencode' }],
    accountVariable: null
  },
  { agent: 'gemini', command: 'gemini', npm: [{ name: '@google/gemini-cli', bin: 'gemini' }], launches: ACP_FLAG_LAUNCHES, env: {}, accountVariable: null },
  // Orca's verified Grok launch.
  { agent: 'grok', command: 'grok', launches: [{ args: ['agent', 'stdio'] }], env: {}, accountVariable: 'GROK_HOME' },
  { agent: 'copilot', command: 'copilot', npm: [{ name: '@github/copilot', bin: 'copilot' }], launches: [ACP_FLAG_LAUNCHES[0]!], env: {}, accountVariable: null },
  { agent: 'qwen-code', command: 'qwen', npm: [{ name: '@qwen-code/qwen-code', bin: 'qwen' }], launches: ACP_FLAG_LAUNCHES, env: {}, accountVariable: null },
  { agent: 'goose', command: 'goose', launches: [ACP_SUBCOMMAND_LAUNCH], env: {}, accountVariable: null },
  { agent: 'kimi', command: 'kimi', launches: [ACP_SUBCOMMAND_LAUNCH, ACP_FLAG_LAUNCHES[0]!], env: {}, accountVariable: null },
  // Google's Antigravity CLI; `agy acp` since 1.5.0, signed in once by running `agy`.
  {
    agent: 'antigravity',
    command: 'agy',
    launches: [ACP_SUBCOMMAND_LAUNCH],
    env: {},
    accountVariable: null
  },
  {
    agent: 'command-code',
    command: 'command-code',
    commands: () => commandCodeBinaries(process.platform),
    npm: [{ name: 'command-code', bin: 'command-code' }],
    launches: [{ args: ['acp'], probe: { args: ['--help'], pattern: COMMAND_CODE_ACP_PROBE } }],
    env: {},
    accountVariable: null
  }
]

const PROBE_TIMEOUT_MS = 8_000
const helpCache = new Map<string, Promise<string>>()

export type ResolvedChatAgent = (
  | { status: 'ready'; argv: string[]; env: Record<string, string>; display: string }
  | { status: Exclude<ChatAgentInfo['status'], 'ready'>; detail: string }
) & { codexConnection?: CodexConnection }

/** The connection this host's next Codex turn uses: only the setting, without probing the install. */
export async function codexConnection(): Promise<CodexConnection> {
  return (await chatAgentLaunch('codex')).codexConnection ?? 'acp'
}

/**
 * How this host starts the agent's ACP server right now (custom command, PATH, probes). A guarded
 * agent the person has not turned on is never started, however it is installed.
 */
export async function resolveChatAgent(agent: ChatAgentId): Promise<ResolvedChatAgent> {
  const launch = await chatAgentLaunch(agent)
  const resolved = await resolveInstalledChatAgent(agent, launch)
  if (agent === 'codex') return { ...resolved, codexConnection: launch.codexConnection ?? 'acp' }
  if (resolved.status !== 'ready' || !isGuardedChatAgent(agent) || launch.consent) return resolved
  return { status: 'needs-consent', detail: guardedAgentNotice(agent) }
}

/** Why a guarded agent waits for the person, as settings and a refused start say it. */
export function guardedAgentNotice(agent: ChatAgentId): string {
  return `${chatAgentLabel(agent)}'s terms forbid using it from another app on consumer plans, and Google suspends accounts that do. Turn it on in Settings › Agents only if you accept that risk.`
}

/** Refuses a guarded agent where no person starts it: a schedule, a workflow, another agent's conversation. */
export function refuseUnattended(agent: string | null | undefined, where: string): void {
  if (!agent || !isGuardedChatAgent(agent)) return
  throw new Error(`${chatAgentLabel(agent)} runs only in threads you start yourself, not in ${where}: its terms forbid driving it from another app, and accounts that do are suspended.`)
}

async function resolveInstalledChatAgent(agent: ChatAgentId, launch: ChatAgentLaunch): Promise<ResolvedChatAgent> {
  if (agent === 'claude') {
    const cli = await resolveClaudeExecutable()
    // Without the CLI the SDK's bundled copy runs, which has no login unless an API key is set.
    if (!cli && !process.env.ANTHROPIC_API_KEY && !launch.env.ANTHROPIC_API_KEY) {
      return { status: 'missing', detail: '`claude` (Claude Code) is not on this host’s PATH: install it and run `claude` once to sign in' }
    }
    return { status: 'ready', argv: [], env: launch.env, display: cli ?? 'Claude Agent SDK' }
  }
  const spec = SPECS.find((s) => s.agent === agent)
  if (!spec) return { status: 'unsupported', detail: `${chatAgentLabel(agent)} has no chat mode yet` }
  const PATH = await hostPath()
  const env = { ...spec.env, ...launch.env }
  if (agent === 'codex' && launch.codexConnection === 'app-server') {
    const base = await codexCommand(launch, env.PATH ?? PATH)
    if (!base) {
      const program = launch.appServerCommand ? splitCommand(launch.appServerCommand)[0] : 'codex'
      return { status: 'missing', detail: `\`${program}\` is not on this host’s PATH` }
    }
    if (!/^\s+app-server\b/m.test(await helpText(base, ['--help']))) {
      return { status: 'unsupported', detail: 'This Codex release does not advertise app-server in `codex --help`' }
    }
    return { status: 'ready', argv: [...base, 'app-server'], env, display: `${launch.appServerCommand ?? 'codex'} app-server` }
  }
  if (launch.command) {
    const [program = '', ...args] = splitCommand(launch.command)
    const found = Bun.which(program, { PATH })
    if (!found) return { status: 'missing', detail: `\`${program}\` (the custom command) is not on this host’s PATH` }
    return { status: 'ready', argv: [...(await resolveShim(found)), ...args], env, display: launch.command }
  }
  const candidates = spec.commands?.() ?? [spec.command]
  let foundName: string | null = null
  let found: string | null = null
  for (const candidate of candidates) {
    found = Bun.which(candidate, { PATH })
    if (found) {
      foundName = candidate
      break
    }
  }
  if (!found || !foundName) {
    if (spec.adapter && Bun.which(spec.adapter.cli, { PATH })) return { status: 'needs-adapter', detail: spec.adapter.hint }
    const names = candidates.map((candidate) => `\`${candidate}\``).join(', ')
    return { status: 'missing', detail: `${names} ${candidates.length > 1 ? 'are' : 'is'} not on this host’s PATH` }
  }
  const base = await resolveShim(found)
  for (const candidate of spec.launches) {
    if (!candidate.probe || candidate.probe.pattern.test(await helpText(base, candidate.probe.args))) {
      return { status: 'ready', argv: [...base, ...candidate.args], env, display: [foundName, ...candidate.args].join(' ') }
    }
  }
  return { status: 'unsupported', detail: `This ${chatAgentLabel(agent)} release has no ACP mode (checked \`${spec.command} --help\`)` }
}

export async function listChatAgents(refresh: boolean): Promise<ChatAgentInfo[]> {
  if (refresh) {
    helpCache.clear()
    await hostPath(true)
    await checkUpdates(true)
  }
  return Promise.all(
    CHAT_AGENT_IDS.map(async (id): Promise<ChatAgentInfo> => {
      const [resolved, launch] = await Promise.all([resolveChatAgent(id), chatAgentLaunch(id)])
      const update = agentUpdate(id)
      const commandCodeModelsInfo =
        id === 'command-code' && resolved.status === 'ready' ? await commandCodeModels(launch) : null
      return {
        id,
        label: chatAgentLabel(id),
        status: resolved.status,
        detail: resolved.status === 'ready' ? resolved.display : resolved.detail,
        accountVariable: id === 'claude' ? 'CLAUDE_CONFIG_DIR' : (SPECS.find((s) => s.agent === id)?.accountVariable ?? null),
        command: launch.command,
        envNames: Object.keys(launch.env).sort(),
        installUrl: installUrl(id, resolved.status),
        update: launch.codexConnection === 'app-server'
          ? (update?.packageName === '@openai/codex' && !launch.appServerCommand ? update : null)
          : launch.command ? null : update,
        ...(id === 'codex' ? { codexConnection: launch.codexConnection ?? 'acp', appServerCommand: launch.appServerCommand ?? null } : {}),
        ...(id === 'claude' ? { claudeChrome: launch.claudeChrome === true } : {}),
        ...(id === 'command-code'
          ? {
              defaultModel: launch.defaultModel ?? null,
              models: commandCodeModelsInfo?.models ?? [],
              catalogDefaultModel: commandCodeModelsInfo?.effectiveDefaultModel ?? null
            }
          : {}),
        ...(isGuardedChatAgent(id) ? { consent: !!launch.consent } : {})
      }
    })
  )
}

/** The npm packages each agent runs from, for the update check. */
function npmAgents(): { id: ChatAgentId; packages: NpmPackage[] }[] {
  return SPECS.map((spec) => ({ id: spec.agent, packages: spec.npm ?? [] })).filter(
    (agent) => agent.packages.length > 0
  )
}

/** Compares installed agent packages with npm; true when an agent's update changed. */
export async function checkUpdates(network: boolean): Promise<boolean> {
  const PATH = await hostPath()
  return checkAgentUpdates(npmAgents(), async (bin) => Bun.which(bin, { PATH }), { network })
}

/** Where to install the agent, or the adapter it lacks: the vendor's own page. */
function installUrl(agent: ChatAgentId, status: ChatAgentInfo['status']): string | null {
  if (status === 'needs-adapter') return SPECS.find((s) => s.agent === agent)?.adapter?.url ?? null
  return chatAgentHomepage(agent)
}

function helpText(base: string[], args: string[]): Promise<string> {
  const key = [...base, ...args].join('\0')
  let pending = helpCache.get(key)
  if (!pending) {
    pending = (async () => {
      const proc = Bun.spawn([...base, ...args], {
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        env: await spawnEnvironment(),
        windowsHide: true
      })
      const timer = setTimeout(() => proc.kill(), PROBE_TIMEOUT_MS)
      const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
      clearTimeout(timer)
      return `${out}\n${err}`
    })().catch((error: unknown) => {
      log(`help probe failed for ${base.join(' ')}: ${String(error)}`)
      return ''
    })
    helpCache.set(key, pending)
  }
  return pending
}

/**
 * The `codex` program Direct connections start: the Direct command from Settings, else `codex` on
 * PATH. npm's Windows `.cmd` shims run their target through cmd.exe, which a kill leaves running;
 * start the target itself (Orca's process-host resolves the same shims).
 */
export async function codexCommand(launch: Pick<ChatAgentLaunch, 'appServerCommand'>, path: string | undefined): Promise<string[] | null> {
  const [program = 'codex', ...args] = launch.appServerCommand ? splitCommand(launch.appServerCommand) : []
  const found = Bun.which(program, { PATH: path })
  return found ? [...(await resolveShim(found)), ...args] : null
}

async function resolveShim(path: string): Promise<string[]> {
  if (process.platform !== 'win32' || !/\.cmd$/i.test(path)) return [path]
  try {
    const text = await readFile(path, 'utf8')
    const targets = [...text.matchAll(/"%dp0%\\([^"]+)"/g)].map((m) => m[1]!)
    const target = targets.at(-1)
    if (!target) return [path]
    const full = join(dirname(path), target)
    if (/\.exe$/i.test(full)) return [full]
    if (/\.[cm]?js$/i.test(full)) return [Bun.which('node', { PATH: await hostPath() }) ?? 'node', full]
  } catch (error) {
    log(`reading shim ${path} failed: ${String(error)}`)
  }
  return [path]
}

/** A settings command line: whitespace-separated, with double quotes around parts that hold spaces. */
function splitCommand(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!)
}

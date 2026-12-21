import * as acp from '@agentclientprotocol/sdk'
import { killTree, trackChild } from './process-tree.ts'
import {
  CHAT_AGENT_OPTION_IDS,
  CODEX_PERMISSION_MODES,
  MCP_TOOL_APPROVAL_META,
  agentPermissionSettings,
  chatAgentLabel,
  permissionModeOfAgent,
  permissionOptionIds,
  type ChatAgentId,
  type ChatAgentOption,
  type ChatAgentSessionState,
  type ChatPermissionMode,
  type CodexConnection,
  type McpToolApproval,
  type ThreadModelOptions,
  type WorkflowStepUsage
} from '@zomfy/protocol'
import { codexConnection, resolveChatAgent } from './chat-agent-launch-specs.ts'
import { CODEX_APP_SERVER_CAPABILITIES, CodexAppServer } from './codex-app-server.ts'
import { readCodexThreadTitle } from './codex-history.ts'
import { log } from './log.ts'
import { spawnEnvironment } from './user-environment.ts'
import { agentEffortOption, agentModelOption, applyAgentModelOptions } from './agent-session-model-options.ts'
import { pipeStderr, stdinWriter } from './acp-agent-stdio.ts'

// One external agent process per harness session. The daemon forwards prompts, cancels and option
// changes and records the resulting chat updates. Codex can use ACP or App Server.

/** A server left idle this long exits; the next turn starts it again on the same conversation. */
const IDLE_EXIT_MS = 15 * 60_000
/** How long a cancelled turn may take to end before its server is stopped (it ignored the cancel). */
const CANCEL_GRACE_MS = 10_000

export type PromptBlocks = acp.ContentBlock[] | (() => acp.ContentBlock[])
export type TranslatePrompt = (blocks: acp.ContentBlock[], agent: 'codex' | 'acp') => acp.ContentBlock[]

/** Asks the person; the caller puts the harness session id on the request. */
export type AskPermission = (request: acp.RequestPermissionRequest) => Promise<acp.RequestPermissionResponse>

export interface AcpAgentSessionHooks {
  /** Records and broadcasts one update for the harness session. */
  emit(update: acp.SessionUpdate): Promise<void>
  onState(state: ChatAgentSessionState): void
  /** The agent's own id for the conversation, kept so a restarted server reopens it. */
  onAgentSessionId(id: string): void
  /** The connection that made the Codex thread now in use, kept so a restarted daemon still knows. */
  onCodexConnection?(connection: CodexConnection): void
  /**
   * The conversation the agent had could not be reopened, and it starts a new one knowing nothing of
   * the chat. Waited for before that conversation's first turn, whose prompt is read after it.
   */
  onConversationLost?(): Promise<void>
  /** MCP servers to offer the agent's session (the manager tools), per what it supports. */
  mcpServers?(capabilities: acp.AgentCapabilities): acp.McpServer[]
  /** Waited for once the session is open, before its first turn (slow MCP servers coming up). */
  ready?(): Promise<void>
  /** Laid over the agent's environment when its server starts (the project's GitHub/GitLab account). */
  env?(): Promise<Record<string, string>>
  /**
   * The permission mode the chat is held to (codex-and-acp-parity.md). `strict`: a turn must not
   * run when the agent has no such mode (a scheduled Master run held read-only).
   */
  permissionMode?(): { mode: ChatPermissionMode; strict: boolean }
  /** The agent changed its own mode (Codex leaving plan mode): the chat's stored mode follows. */
  onPermissionMode?(mode: ChatPermissionMode): void
  /** Zomfy's instructions: Direct's developer instructions, else ahead of a new conversation's first prompt. */
  instructions?(): string | null
  /** A title the agent gave its conversation. */
  onTitle?(title: string): void
  initialModelOptions?(): ThreadModelOptions | undefined
  catalogProbe?: AbortSignal
}

interface Running {
  proc: Bun.Subprocess<'pipe', 'pipe', 'pipe'>
  conn: acp.ClientConnection | CodexAppServer
  agentSessionId: string
  capabilities: acp.AgentCapabilities
  env: NodeJS.ProcessEnv
}

type SessionSetup = Pick<acp.NewSessionResponse, 'modes' | 'configOptions'> & { models?: unknown }

export class AcpAgentSession {
  private running: Running | null = null
  private starting: Promise<Running> | null = null
  private stopping: Promise<void> | null = null
  /** Updates the agent replays while `session/load` reopens a conversation the transcript has. */
  private replaying = false
  private ask: AskPermission | null = null
  /** The running turn's abort: a cancel answers the agent's open permission asks for the person. */
  private turnSignal: AbortSignal | null = null
  /** Ends when the running turn has ended; the next turn waits for it (ACP runs one prompt at a time). */
  private turn: Promise<void> | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  /** A conversation Zomfy just opened: its first prompt carries Zomfy's instructions. */
  private instructionsDue = false
  /** Set while Zomfy puts the session in the chat's mode; its own changes are not the agent's. */
  private applyingMode = false
  /** Whether this server's session was put in the chat's mode yet; until then its mode is its own default. */
  private modeApplied = false
  /** This turn's tool calls' titles, to tell which MCP tool a permission ask is for. */
  private readonly toolTitles = new Map<string, string>()

  constructor(
    readonly agent: Exclude<ChatAgentId, 'claude'>,
    private readonly cwd: string,
    private agentSessionId: string | null,
    private state: ChatAgentSessionState,
    private readonly hooks: AcpAgentSessionHooks,
    /** The connection that made the Codex thread `agentSessionId` names: ACP never replaces a Direct one. */
    private threadConnection: CodexConnection | null = null
  ) {}

  /** Starts the server and opens (or reopens) its session, once. */
  ensureStarted(): Promise<Running> {
    if (this.running) return Promise.resolve(this.running)
    this.starting ??= this.start().finally(() => (this.starting = null))
    return this.starting
  }

  /** What the last turn used, when the agent reports it. */
  lastUsage: WorkflowStepUsage | null = null
  cancelGraceMs = CANCEL_GRACE_MS

  /** Resolves once no turn is running; a turn aborted for a newer prompt ends first (send now). */
  async settled(): Promise<void> {
    while (this.turn) await this.turn
  }

  /**
   * The agent's own name for its conversation, when it keeps one Zomfy can read without asking a
   * model (thread-title-summaries.md): Codex's thread name. Other agents send theirs as updates.
   */
  async readTitle(): Promise<string | undefined> {
    const running = this.running
    if (!running || this.agent !== 'codex') return undefined
    return running.conn instanceof CodexAppServer
      ? running.conn.readTitle()
      : readCodexThreadTitle(running.agentSessionId, running.env)
  }

  /** `blocks` as a function is read once the agent's session is open, just before the prompt goes to it. */
  /** `translate`: the prompt's skill and file mentions in this agent's form (mention-translation.ts). */
  async prompt(blocks: PromptBlocks, abort: AbortController, ask: AskPermission, translate?: TranslatePrompt): Promise<acp.StopReason> {
    while (this.turn) await this.turn
    let release!: () => void
    const turn = new Promise<void>((resolve) => (release = resolve))
    this.turn = turn
    try {
      return await this.runTurn(blocks, abort.signal, ask, translate)
    } finally {
      if (this.turn === turn) this.turn = null
      release()
    }
  }

  private async runTurn(blocks: PromptBlocks, signal: AbortSignal, ask: AskPermission, translate?: TranslatePrompt): Promise<acp.StopReason> {
    const aborted = whenAborted(signal)
    try {
      // A Stop while the server starts ends the turn now; the start goes on for the next one.
      const running = await Promise.race([this.startForTurn(signal), aborted.promise])
      if (!running || signal.aborted) return 'cancelled'
      this.clearIdle()
      await this.holdPermissionMode(running)
      const given = typeof blocks === 'function' ? blocks() : blocks
      const spoken = translate ? translate(given, running.conn instanceof CodexAppServer ? 'codex' : 'acp') : given
      let prompt = await this.promptFor(spoken, running.capabilities.promptCapabilities)
      if (signal.aborted) return 'cancelled'
      // Direct takes them as the thread's developer instructions; an ACP agent once per conversation.
      if (this.instructionsDue && !(running.conn instanceof CodexAppServer)) {
        this.instructionsDue = false
        const instructions = this.hooks.instructions?.()
        if (instructions) prompt = [{ type: 'text', text: instructionsBlock(instructions) }, ...prompt]
      }
      this.ask = ask
      this.turnSignal = signal
      const conn = running.conn
      const request = conn instanceof CodexAppServer
        ? conn.prompt(prompt)
        : conn.agent.request(acp.methods.agent.session.prompt, { sessionId: running.agentSessionId, prompt })
      const answeredAtAll = request.then(
        () => true,
        () => true
      )
      const cancelled = aborted.promise.then(async () => {
        if (conn instanceof CodexAppServer) conn.cancel()
        else void conn.agent.notify(acp.methods.agent.session.cancel, { sessionId: running.agentSessionId }).catch(() => undefined)
        const ended = await Promise.race([answeredAtAll, Bun.sleep(this.cancelGraceMs).then(() => false)])
        if (!ended && this.running === running) {
          log(`${this.agent} ignored a cancel for ${this.cancelGraceMs}ms; stopping its server`)
          await this.stopProcess()
        }
        return 'cancelled' as const
      })
      // A cancelled turn whose server was stopped fails its request; that is still just a Stop.
      const answered = request.catch(async (error: unknown) => {
        if (conn instanceof CodexAppServer && conn.closed && this.running === running) await this.stopProcess()
        if (signal.aborted) return 'cancelled' as const
        throw error
      })
      const response = await Promise.race([answered, cancelled])
      if (typeof response === 'string') return response
      this.lastUsage = reportedUsage(response)
      return response.stopReason
    } finally {
      aborted.dispose()
      this.ask = null
      this.turnSignal = null
      this.toolTitles.clear()
      if (!this.disposed) this.armIdle()
    }
  }

  /** Puts the running session in the chat's permission mode now (the person changed it); a no-op while it is down. */
  async refreshPermissionMode(): Promise<void> {
    if (this.running) await this.applyPermissionMode(this.running)
  }

  /** Before a turn: the session is in the chat's mode, or a strict chat's turn does not start. */
  private async holdPermissionMode(running: Running): Promise<void> {
    const wanted = this.hooks.permissionMode?.()
    if (!wanted) return
    if (await this.applyPermissionMode(running)) return
    if (wanted.strict) {
      throw new Error(`${chatAgentLabel(this.agent)} has no mode Zomfy can hold to ${wanted.mode}, so this run did not start`)
    }
  }

  /** Sets the agent's mode options for the chat's permission mode; false when the agent has no such mode. */
  private async applyPermissionMode(running: Running): Promise<boolean> {
    const wanted = this.hooks.permissionMode?.()
    if (!wanted) return true
    const settings = agentPermissionSettings(this.agent, wanted.mode, this.state.options)
    if (!settings) return false
    this.applyingMode = true
    try {
      for (const { optionId, value } of settings) {
        if (this.state.options.find((o) => o.id === optionId)?.currentValue !== value) await this.applyOption(running, optionId, value)
      }
      this.modeApplied = true
    } finally {
      this.applyingMode = false
    }
    return true
  }

  /** The agent changed its own mode: the chat's stored mode follows, by the mapping read backwards. */
  private reportMode(): void {
    if (this.applyingMode || !this.modeApplied) return
    const wanted = this.hooks.permissionMode?.()
    if (!wanted) return
    const now = permissionModeOfAgent(this.agent, this.state.options, wanted.mode)
    if (now && now !== wanted.mode) this.hooks.onPermissionMode?.(now)
  }

  /** Puts the session on `model`, and fails when the agent offers no such model. */
  async useModel(model: string): Promise<void> {
    await this.ensureStarted()
    await applyAgentModelOptions(chatAgentLabel(this.agent), () => this.state.options, (id, value) => this.setOption(id, value), { model, effort: null })
  }

  async setOption(optionId: string, value: string): Promise<void> {
    await this.applyOption(await this.ensureStarted(), optionId, value)
    this.armIdle()
  }

  private async applyOption({ conn, agentSessionId: sessionId }: Running, optionId: string, value: string): Promise<void> {
    if (conn instanceof CodexAppServer) {
      conn.setOption(optionId, value)
      this.setState({ options: conn.options() })
    } else if (optionId === CHAT_AGENT_OPTION_IDS.mode) {
      await conn.agent.request(acp.methods.agent.session.setMode, { sessionId, modeId: value })
      this.patchOption(optionId, value)
    } else if (optionId === CHAT_AGENT_OPTION_IDS.model) {
      // ACP's unstable model selection, for agents that predate config options.
      await conn.agent.request('session/set_model', { sessionId, modelId: value })
      this.patchOption(optionId, value)
    } else {
      const { configOptions } = await conn.agent.request(acp.methods.agent.session.setConfigOption, {
        sessionId,
        configId: optionId,
        value
      })
      this.setState({ options: optionsFrom({ configOptions }) })
    }
  }

  dispose(): void {
    this.disposed = true
    this.clearIdle()
    void this.stopProcess()
  }

  private async startForTurn(signal: AbortSignal): Promise<Running | null> {
    if (this.agent === 'codex') {
      // Let a previous warm start finish before making a connection decision for this turn.
      const running = this.running ?? await this.starting?.catch(() => null)
      if (running && !signal.aborted) {
        const choice = await codexConnection()
        const direct = running.conn instanceof CodexAppServer
        if (direct !== (choice === 'app-server') || (running.conn instanceof CodexAppServer && running.conn.closed)) {
          await this.stopProcess()
        }
      }
    }
    return signal.aborted ? null : this.ensureStarted()
  }

  private async start(): Promise<Running> {
    await this.stopping
    if (this.disposed) throw new Error('The chat closed while its agent started')
    this.setState({ phase: 'starting', error: null })
    const resolved = await resolveChatAgent(this.agent)
    if (resolved.status !== 'ready') return this.fail(resolved.detail)
    const label = chatAgentLabel(this.agent)
    const env = { ...(await spawnEnvironment()), ...resolved.env, ...(await this.hooks.env?.().catch(() => ({}))) }
    const proc = Bun.spawn(resolved.argv, {
      cwd: this.cwd,
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
      env,
      signal: this.hooks.catalogProbe,
      windowsHide: true,
      // Its own process group, so stopping it reaches the CLI and MCP servers it starts.
      detached: process.platform !== 'win32'
    })
    trackChild(proc)
    void pipeStderr(proc.stderr, this.agent)
    const connection = resolved.codexConnection ?? 'acp'
    const input = stdinWriter(proc.stdin)
    const conn = connection === 'app-server'
      ? new CodexAppServer(input, proc.stdout, (update) => this.hooks.emit(update), (request) => this.permission(request), (title) => this.hooks.onTitle?.(title))
      : acp.client({ name: 'zomfy' })
        .onRequest('session/request_permission', (ctx) => this.permission(ctx.params))
        .onNotification('session/update', (ctx) => this.onUpdate(ctx.params))
        .connect(acp.ndJsonStream(input, proc.stdout))
    void proc.exited.then(async (code) => {
      log(`${this.agent} ${connection} server exited (${code})`)
      if (conn instanceof CodexAppServer) await conn.drained
      else conn.close()
      if (this.running?.proc === proc) this.running = null
    })

    try {
      const capabilities = conn instanceof CodexAppServer
        ? CODEX_APP_SERVER_CAPABILITIES
        : (await conn.agent.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          // The agent edits and runs commands locally.
          clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
          clientInfo: { name: 'zomfy', title: 'Zomfy', version: '0.0.1' }
        })).agentCapabilities ?? {}
      const opened = conn instanceof CodexAppServer
        ? { agentSessionId: await this.openCodex(conn, capabilities), options: conn.options() }
        : await this.openSession(conn, capabilities).then(({ agentSessionId, setup }) => ({ agentSessionId, options: optionsFrom(setup) }))
      const { agentSessionId, options } = opened
      await this.hooks.ready?.()
      const running: Running = { proc, conn, agentSessionId, capabilities, env }
      const initial = this.hooks.initialModelOptions?.()
      const saved = this.state.options
      this.modeApplied = false
      this.setState({ options, commands: connection === 'app-server' ? [] : this.state.commands })
      if (initial) {
        await applyAgentModelOptions(label, () => this.state.options, (id, value) => this.applyOption(running, id, value), initial)
      } else {
        // The chat's mode is owned separately. Restore the other saved choices before any turn.
        const held = this.hooks.permissionMode ? permissionOptionIds(this.agent, options) : []
        await this.restoreOptions(running, saved.filter((o) => !held.includes(o.id)))
      }
      await this.applyPermissionMode(running).catch((error) => log(`${this.agent}: setting the permission mode failed: ${String(error)}`))
      if (this.disposed) {
        this.running = running
        this.stopProcess()
        throw new Error('The chat closed while its agent started')
      }
      this.running = running
      this.setState({ phase: 'ready', error: null })
      this.armIdle()
      return running
    } catch (error) {
      conn.close()
      killTree(proc)
      if (proc.exitCode === null) proc.kill()
      const message = error instanceof Error ? error.message : String(error)
      return this.fail(/auth/i.test(message) ? `${label} is not signed in on this host: ${message}` : message)
    }
  }

  private async openCodex(conn: CodexAppServer, capabilities: acp.AgentCapabilities): Promise<string> {
    const wanted = this.hooks.permissionMode?.()
    const preset = wanted ? CODEX_PERMISSION_MODES[wanted.mode] : undefined
    const id = await conn.open(this.cwd, this.agentSessionId, this.hooks.mcpServers?.(capabilities) ?? [], {
      ...(preset ? { mode: preset.mode, collaboration: preset.collaboration } : {}),
      ephemeral: Boolean(this.hooks.catalogProbe),
      developerInstructions: this.hooks.instructions?.() ?? null
    })
    if (id !== this.agentSessionId) {
      this.agentSessionId = id
      this.hooks.onAgentSessionId(id)
      this.madeThread('app-server')
    }
    return id
  }

  private madeThread(connection: CodexConnection): void {
    this.threadConnection = connection
    this.hooks.onCodexConnection?.(connection)
  }

  /** Reopens the conversation a restarted server left behind, or starts one. */
  private async openSession(
    conn: acp.ClientConnection,
    capabilities: acp.AgentCapabilities
  ): Promise<{ agentSessionId: string; setup: SessionSetup }> {
    const previous = this.agentSessionId
    const mcpServers = this.hooks.mcpServers?.(capabilities) ?? []
    if (previous) {
      const request = { sessionId: previous, cwd: this.cwd, mcpServers }
      try {
        if (capabilities.sessionCapabilities?.resume) {
          return { agentSessionId: previous, setup: await conn.agent.request(acp.methods.agent.session.resume, request) }
        }
        if (capabilities.loadSession) {
          // The transcript already holds the conversation; drop the agent's replay of it.
          this.replaying = true
          try {
            return { agentSessionId: previous, setup: await conn.agent.request(acp.methods.agent.session.load, request) }
          } finally {
            this.replaying = false
          }
        }
      } catch (error) {
        if (this.threadConnection === 'app-server') throw error
        log(`${this.agent} could not reopen ${previous}: ${String(error)}`)
      }
      if (this.threadConnection === 'app-server') throw new Error('The ACP adapter cannot reopen this Codex thread')
      await this.hooks.emit({
        sessionUpdate: 'notice',
        severity: 'warning',
        title: `${chatAgentLabel(this.agent)} could not reopen its conversation; the next message starts a new one, from a selection of this chat`
      })
    }
    const created = await conn.agent.request(acp.methods.agent.session.new, { cwd: this.cwd, mcpServers })
    this.instructionsDue = true
    this.agentSessionId = created.sessionId
    this.hooks.onAgentSessionId(created.sessionId)
    if (this.agent === 'codex') this.madeThread('acp')
    if (previous) await this.hooks.onConversationLost?.()
    return { agentSessionId: created.sessionId, setup: created }
  }

  /** Choices the person made before the server restarted, which a reopened session may have lost. */
  private async restoreOptions(running: Running, saved: ChatAgentOption[]): Promise<void> {
    const model = this.agent === 'codex' ? agentModelOption(saved) : undefined
    const effort = this.agent === 'codex' ? agentEffortOption(saved) : undefined
    const ordered = [model, effort, ...saved.filter((option) => option !== model && option !== effort)]
    for (const option of ordered) {
      if (!option) continue
      const now = this.state.options.find((o) => o.id === option.id)
        ?? (this.agent === 'codex' && (option.category === 'model' || option.category === 'thought_level')
          ? this.state.options.find((o) => o.category === option.category) : undefined)
      if (!now || now.currentValue === option.currentValue) continue
      if (!now.choices.some((c) => c.value === option.currentValue)) continue
      await this.applyOption(running, now.id, option.currentValue).catch((error) =>
        log(`restoring ${now.id} failed: ${String(error)}`)
      )
    }
  }

  private async permission(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    // Asked outside a turn (none should be): nobody is there to answer.
    const { ask, turnSignal } = this
    if (!ask || !turnSignal || turnSignal.aborted) return { outcome: { outcome: 'cancelled' } }
    // ACP: once the turn is cancelled, its open asks are answered `cancelled`, or the agent waits on them.
    const aborted = whenAborted(turnSignal)
    try {
      return await Promise.race([ask(this.namedMcpApproval(params)), aborted.promise.then((): acp.RequestPermissionResponse => ({ outcome: { outcome: 'cancelled' } }))])
    } finally {
      aborted.dispose()
    }
  }

  /** An ask to run an MCP tool says which (`mcp.<server>.<tool>`), so the daemon can answer its own tools. */
  private namedMcpApproval(params: acp.RequestPermissionRequest): acp.RequestPermissionRequest {
    if (params._meta?.[MCP_TOOL_APPROVAL_META]) return params
    const title = params.toolCall.title ?? this.toolTitles.get(params.toolCall.toolCallId) ?? ''
    const named = /^mcp\.([^.]+)\.(.+)$/.exec(title)
    if (!named) return params
    const approval: McpToolApproval = { server: named[1]!, tool: named[2]! }
    return { ...params, _meta: { ...params._meta, [MCP_TOOL_APPROVAL_META]: approval } }
  }

  private async onUpdate({ sessionId, update }: acp.SessionNotification): Promise<void> {
    if (this.replaying) return
    switch (update.sessionUpdate) {
      case 'config_option_update':
        this.setState({ options: optionsFrom({ configOptions: update.configOptions }) })
        this.reportMode()
        return
      case 'current_mode_update':
        this.patchOption(CHAT_AGENT_OPTION_IDS.mode, update.currentModeId)
        this.reportMode()
        return
      case 'available_commands_update':
        this.setState({
          commands: update.availableCommands.map((c) => ({
            name: c.name,
            description: c.description,
            argumentHint: c.input && 'hint' in c.input ? c.input.hint : ''
          }))
        })
        return
      case 'user_message_chunk':
        // The daemon echoes the prompt itself.
        return
      case 'session_info_update':
        // Another session's title (a subagent's) is not this thread's.
        if (sessionId === this.agentSessionId && typeof update.title === 'string' && update.title.trim()) this.hooks.onTitle?.(update.title.trim())
        return
      case 'tool_call':
        if (update.title) this.toolTitles.set(update.toolCallId, update.title)
        await this.hooks.emit(update)
        return
      case 'tool_call_update':
        if (update.title) this.toolTitles.set(update.toolCallId, update.title)
        await this.hooks.emit(withOutputText(update))
        return
      default:
        await this.hooks.emit(update)
    }
  }

  private async promptFor(blocks: acp.ContentBlock[], caps: acp.PromptCapabilities | undefined): Promise<acp.ContentBlock[]> {
    const out: acp.ContentBlock[] = []
    let droppedImage = false
    for (const block of blocks) {
      if (block.type === 'image' && !caps?.image) droppedImage = true
      else if (block.type === 'resource' && !caps?.embeddedContext) {
        out.push({
          type: 'text',
          text: 'text' in block.resource ? `<context uri="${block.resource.uri}">\n${block.resource.text}\n</context>` : `@${block.resource.uri}`
        })
      } else out.push(block)
    }
    if (droppedImage) {
      await this.hooks.emit({ sessionUpdate: 'notice', severity: 'warning', title: `${chatAgentLabel(this.agent)} does not take images; they were left out` })
    }
    return out
  }

  private patchOption(id: string, value: string): void {
    this.setState({ options: this.state.options.map((o) => (o.id === id ? { ...o, currentValue: value } : o)) })
  }

  private setState(patch: Partial<ChatAgentSessionState>): void {
    this.state = { ...this.state, ...patch }
    // Startup choices may be partial until the model, effort and permissions have all been applied.
    if (patch.phase || this.state.phase !== 'starting') this.hooks.onState(this.state)
  }

  private fail(error: string): never {
    this.setState({ phase: 'failed', error })
    throw new Error(error)
  }

  private armIdle(): void {
    this.clearIdle()
    this.idleTimer = setTimeout(() => void this.stopProcess(), IDLE_EXIT_MS)
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private stopProcess(): Promise<void> {
    const running = this.running
    if (!running) return this.stopping ?? Promise.resolve()
    this.running = null
    running.conn.close()
    // Wait for the old process to release any thread lock before opening the other transport.
    void Promise.resolve(running.proc.stdin.end()).catch(() => undefined)
    const timer = setTimeout(() => {
      killTree(running.proc)
      if (running.proc.exitCode === null) running.proc.kill()
    }, 3_000)
    const stopped = running.proc.exited.then(() => {
      clearTimeout(timer)
      if (this.stopping === stopped) this.stopping = null
    })
    this.stopping = stopped
    return stopped
  }
}

/** Zomfy's instructions ahead of a conversation's first prompt; the transcript never shows them. */
function instructionsBlock(text: string): string {
  return `<zomfy-instructions>\nZomfy, the app this conversation runs in, asks you to follow these instructions for the whole conversation.\n\n${text}\n</zomfy-instructions>`
}

export function emptyAgentState(): ChatAgentSessionState {
  return { phase: 'starting', error: null, options: [], commands: [] }
}

/** ACP's config options, session modes and (unstable) models, as one list of choices. */
function optionsFrom(setup: SessionSetup): ChatAgentOption[] {
  const options: ChatAgentOption[] = []
  for (const option of setup.configOptions ?? []) {
    if (option.type !== 'select') continue
    const choices = option.options.flatMap((entry) => ('group' in entry ? entry.options : [entry]))
    options.push({
      id: option.id,
      name: option.name,
      category: option.category ?? null,
      currentValue: option.currentValue,
      choices: choices.map((c) => ({ value: c.value, name: c.name, description: c.description ?? null }))
    })
  }
  const has = (category: string) => options.some((o) => o.category === category)
  if (setup.modes && !has('mode')) {
    options.push({
      id: CHAT_AGENT_OPTION_IDS.mode,
      name: 'Mode',
      category: 'mode',
      currentValue: setup.modes.currentModeId,
      choices: setup.modes.availableModes.map((m) => ({ value: m.id, name: m.name, description: m.description ?? null }))
    })
  }
  const models = unstableModels(setup.models)
  if (models && !has('model')) options.push(models)
  return options
}

function unstableModels(value: unknown): ChatAgentOption | null {
  if (typeof value !== 'object' || value === null) return null
  const { currentModelId, availableModels } = value as { currentModelId?: unknown; availableModels?: unknown }
  if (typeof currentModelId !== 'string' || !Array.isArray(availableModels)) return null
  const choices = availableModels.flatMap((m: { modelId?: unknown; name?: unknown; description?: unknown }) =>
    typeof m?.modelId === 'string'
      ? [{ value: m.modelId, name: typeof m.name === 'string' ? m.name : m.modelId, description: typeof m.description === 'string' ? m.description : null }]
      : []
  )
  return { id: CHAT_AGENT_OPTION_IDS.model, name: 'Model', category: 'model', currentValue: currentModelId, choices }
}

/** Agents that report a command's output only in `rawOutput` (OpenCode's `metadata.output`) get it as text. */
export function withOutputText(update: Extract<acp.SessionUpdate, { sessionUpdate: 'tool_call_update' }>): acp.SessionUpdate {
  if (update.content?.length || typeof update.rawOutput !== 'object' || update.rawOutput === null) return update
  const raw = update.rawOutput as { output?: unknown; stdout?: unknown; metadata?: { output?: unknown } }
  const text = [raw.output, raw.stdout, raw.metadata?.output].find((v): v is string => typeof v === 'string')
  return text ? { ...update, content: [{ type: 'content', content: { type: 'text', text } }] } : update
}

/** Resolves when `signal` aborts (at once if it has); `dispose` drops the listener. */
function whenAborted(signal: AbortSignal): { promise: Promise<void>; dispose(): void } {
  let onAbort: () => void = () => {}
  const promise = new Promise<void>((resolve) => {
    onAbort = () => resolve()
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  return { promise, dispose: () => signal.removeEventListener('abort', onAbort) }
}

/** Token usage an agent may put on its prompt answer (ACP's unstable `usage`), read defensively. */
function reportedUsage(response: object): WorkflowStepUsage | null {
  const usage: unknown = 'usage' in response ? response.usage : null
  if (!usage || typeof usage !== 'object') return null
  const count = (key: string) => (key in usage && typeof (usage as Record<string, unknown>)[key] === 'number' ? Number((usage as Record<string, unknown>)[key]) : 0)
  if (!('inputTokens' in usage)) return null
  return { inputTokens: count('inputTokens'), outputTokens: count('outputTokens'), cacheReadTokens: count('cachedReadTokens') }
}

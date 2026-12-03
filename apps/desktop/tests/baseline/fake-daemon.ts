// A scripted daemon for the desktop baseline (docs/refactor/baseline.md): a WebSocket server that
// speaks the daemon's JSON-RPC, answers the window's requests from handlers the scenario sets, and
// sends notifications and requests when the scenario says. It records every request the window
// makes, so what the window asks for is pinned as well as what it does with the answers.

type Json = Record<string, unknown>
type Handler = (params: Json) => unknown | Promise<unknown>

export interface RecordedRequest {
  method: string
  params: unknown
}

export interface FakeDaemon {
  /** What the window's connect needs in VITE_HARNESS_DAEMON. */
  info: string
  /** Answers `method` with `handler`'s result (a thrown error becomes a JSON-RPC error). */
  on(method: string, handler: Handler): void
  /** Resolves with the params of the next request for `method` (or one already waiting). */
  next(method: string): Promise<Json>
  notify(method: string, params: unknown): void
  /** Sends a request to the window; resolves with its reply's result. */
  request(method: string, params: unknown): Promise<unknown>
  /** Every request the window made, in order, since the last `takeRequests`. */
  takeRequests(): RecordedRequest[]
  /** Drops the link, as a daemon that went away does. */
  drop(): void
  stop(): void
}

export function startFakeDaemon(): FakeDaemon {
  const handlers = new Map<string, Handler>()
  const waiting = new Map<string, ((params: Json) => void)[]>()
  const unclaimed = new Map<string, Json[]>()
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>()
  let recorded: RecordedRequest[] = []
  let socket: { send(data: string): void; close(): void } | null = null
  let nextId = 1_000_000

  const send = (message: Json) => socket?.send(JSON.stringify({ jsonrpc: '2.0', ...message }))

  async function answer(id: unknown, method: string, params: Json): Promise<void> {
    recorded.push({ method, params })
    const resolveWaiter = waiting.get(method)?.shift()
    if (resolveWaiter) resolveWaiter(params)
    else unclaimed.set(method, [...(unclaimed.get(method) ?? []), params])
    const handler = handlers.get(method)
    if (!handler) {
      send({ id, error: { code: -32601, message: `Method not found: ${method}` } })
      return
    }
    try {
      send({ id, result: (await handler(params)) ?? null })
    } catch (error) {
      send({ id, error: { code: -32603, message: error instanceof Error ? error.message : String(error) } })
    }
  }

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req, srv) {
      const protocol = req.headers.get('sec-websocket-protocol') ?? ''
      if (srv.upgrade(req, { headers: protocol ? { 'Sec-WebSocket-Protocol': protocol.split(',')[0]!.trim() } : {} })) return
      return new Response('not a websocket', { status: 400 })
    },
    websocket: {
      open(ws) {
        socket = ws
      },
      message(_ws, raw) {
        for (const line of String(raw).split('\n')) {
          if (!line.trim()) continue
          const message = JSON.parse(line) as Json
          if (typeof message.method === 'string' && message.id !== undefined) {
            void answer(message.id, message.method, (message.params ?? {}) as Json)
          } else if (typeof message.method === 'string') {
            recorded.push({ method: message.method, params: message.params })
          } else if (typeof message.id === 'number' && pending.has(message.id)) {
            const waiter = pending.get(message.id)!
            pending.delete(message.id)
            if (message.error) waiter.reject(message.error)
            else waiter.resolve(message.result)
          }
        }
      },
      close() {
        socket = null
        // Requests to the window die with the link.
        for (const waiter of pending.values()) waiter.reject(new Error('link closed'))
        pending.clear()
      }
    }
  })

  return {
    info: JSON.stringify({ url: `ws://127.0.0.1:${server.port}`, token: 'token', protocolPrefix: 'zomfy.' }),
    on: (method, handler) => void handlers.set(method, handler),
    next(method) {
      const ready = unclaimed.get(method)?.shift()
      if (ready) return Promise.resolve(ready)
      return new Promise((resolve) => waiting.set(method, [...(waiting.get(method) ?? []), resolve]))
    },
    notify: (method, params) => send({ method, params }),
    request(method, params) {
      const id = nextId++
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        send({ id, method, params })
      })
    },
    takeRequests() {
      const taken = recorded
      recorded = []
      unclaimed.clear()
      return taken
    },
    drop: () => socket?.close(),
    stop: () => server.stop(true)
  }
}

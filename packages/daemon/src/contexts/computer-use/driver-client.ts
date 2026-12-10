// One `cua-driver mcp` process, spoken to over stdio (newline-delimited JSON-RPC). The computer
// server starts one per chat that uses it, and one for the window picker; killing it ends every call
// it is running, which is how Stop works.

import { DRIVER_ENV } from "./pin.ts";

export interface DriverTool {
  name: string;
  description?: string;
  inputSchema?: { properties?: Record<string, unknown>; [key: string]: unknown };
  [key: string]: unknown;
}

/** An MCP tools/call result, as the driver returns it. */
export interface DriverResult {
  content?: { type: string; text?: string; data?: string; mimeType?: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [key: string]: unknown;
}

export interface DriverConnection {
  listTools(): Promise<DriverTool[]>;
  call(name: string, args: Record<string, unknown>): Promise<DriverResult>;
  /** Ends the process; calls still running fail. */
  close(): void;
  readonly closed: boolean;
}

export type DriverStarter = (program: string) => Promise<DriverConnection>;

class StdioDriver implements DriverConnection {
  private nextId = 0;
  private readonly waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  closed = false;

  constructor(private readonly proc: Bun.Subprocess<"pipe", "pipe", "ignore">) {
    void this.read();
    void proc.exited.then(() => this.fail(new Error("Cua Driver stopped.")));
  }

  private async read(): Promise<void> {
    let buffered = "";
    const decoder = new TextDecoder();
    try {
      for await (const chunk of this.proc.stdout) {
        buffered += decoder.decode(chunk, { stream: true });
        let newline: number;
        while ((newline = buffered.indexOf("\n")) !== -1) {
          const line = buffered.slice(0, newline).trim();
          buffered = buffered.slice(newline + 1);
          if (line) this.receive(line);
        }
      }
    } catch {
      // The process went; exited fails what is waiting.
    }
  }

  private receive(line: string): void {
    let message: { id?: unknown; result?: unknown; error?: { message?: string } };
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof message.id !== "number") return;
    const entry = this.waiting.get(message.id);
    if (!entry) return;
    this.waiting.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message ?? "Cua Driver error"));
    else entry.resolve(message.result);
  }

  private fail(error: Error): void {
    this.closed = true;
    for (const entry of this.waiting.values()) entry.reject(error);
    this.waiting.clear();
  }

  request(method: string, params: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("Cua Driver stopped."));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      this.proc.stdin.flush();
    });
  }

  notify(method: string): void {
    this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method })}\n`);
    this.proc.stdin.flush();
  }

  async listTools(): Promise<DriverTool[]> {
    const result = (await this.request("tools/list", {})) as { tools?: DriverTool[] };
    return result.tools ?? [];
  }

  async call(name: string, args: Record<string, unknown>): Promise<DriverResult> {
    return (await this.request("tools/call", { name, arguments: args })) as DriverResult;
  }

  close(): void {
    if (this.closed) return;
    this.fail(new Error("Stopped."));
    this.proc.kill();
  }
}

/** Starts `<program> mcp` and finishes MCP's handshake. */
export const startDriver: DriverStarter = async (program) => {
  const proc = Bun.spawn([program, "mcp"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    env: { ...process.env, ...DRIVER_ENV },
  });
  const driver = new StdioDriver(proc);
  await driver.request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "zomfy", version: "1" },
  });
  driver.notify("notifications/initialized");
  return driver;
};

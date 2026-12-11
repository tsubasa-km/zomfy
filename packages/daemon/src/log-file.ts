import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";

// The daemon's log kept in a file, two files of at most 5 MB (docs/specs/daemon-log-file.md).
// Logging must never hold up or bring down the daemon: lines are queued and written in the
// background, and a write that fails (a full disk, a locked file) drops lines, counted, instead.

export const LOG_FILE_NAME = "daemon.log";
const MB = 1024 * 1024;

export interface LogFileOptions {
  /** Size at which daemon.log becomes daemon.log.1 and a new one starts. */
  maxBytes?: number;
  /** Lines waiting beyond this are dropped and counted. */
  maxQueuedBytes?: number;
  /** How long writing pauses after a failed write. */
  retryAfterMs?: number;
  now?: () => number;
}

export class LogFile {
  readonly path: string;
  readonly olderPath: string;
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly maxQueuedBytes: number;
  private readonly retryAfterMs: number;
  private readonly now: () => number;
  private queue: string[] = [];
  private queuedBytes = 0;
  /** Lines lost since the last successful write; the next write says how many. */
  private dropped = 0;
  /** The file's size, or null when it must be read again (at start, after a failure). */
  private size: number | null = null;
  private pausedUntil = 0;
  private draining: Promise<void> | null = null;

  constructor(dir: string, options: LogFileOptions = {}) {
    this.path = join(dir, LOG_FILE_NAME);
    this.olderPath = `${this.path}.1`;
    this.dir = dir;
    this.maxBytes = options.maxBytes ?? 5 * MB;
    this.maxQueuedBytes = options.maxQueuedBytes ?? MB;
    this.retryAfterMs = options.retryAfterMs ?? 30_000;
    this.now = options.now ?? Date.now;
  }

  /** Queues one line (with its newline); returns at once. */
  write(line: string): void {
    const bytes = Buffer.byteLength(line);
    if (this.now() < this.pausedUntil || this.queuedBytes + bytes > this.maxQueuedBytes) {
      this.dropped++;
      return;
    }
    this.queue.push(line);
    this.queuedBytes += bytes;
    this.kick();
  }

  /** Resolves once every line queued so far has been written or dropped. */
  async flushed(): Promise<void> {
    while (this.draining) await this.draining;
  }

  private kick(): void {
    if (this.draining) return;
    this.draining = this.drain().then(() => {
      this.draining = null;
      if (this.queue.length > 0) this.kick();
    });
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const lines = this.queue;
      this.queue = [];
      this.queuedBytes = 0;
      const lost = this.dropped;
      const text = (lost > 0 ? `${new Date(this.now()).toISOString()} [zomfy] ${lost} log lines were dropped while this file could not be written\n` : "") + lines.join("");
      const bytes = Buffer.byteLength(text);
      try {
        await mkdir(this.dir, { recursive: true });
        this.size ??= await stat(this.path).then((s) => s.size, () => 0);
        if (this.size > 0 && this.size + bytes > this.maxBytes) {
          // Until this succeeds nothing is written, so the two files stay within their cap.
          await rename(this.path, this.olderPath);
          this.size = 0;
        }
        await appendFile(this.path, text);
        this.size += bytes;
        this.dropped -= lost;
      } catch {
        // Never thrown and never logged: logging it would only queue more lines for this file.
        this.dropped += lines.length + this.queue.length;
        this.queue = [];
        this.queuedBytes = 0;
        this.size = null;
        this.pausedUntil = this.now() + this.retryAfterMs;
        return;
      }
    }
  }
}

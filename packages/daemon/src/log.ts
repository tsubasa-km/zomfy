import { LogFile } from "./log-file.ts";

// stdout carries the ACP stream, so every diagnostic must go to stderr.
let filter: ((message: string) => string) | null = null;
/** Where the daemon also keeps its log, once main.ts says so (docs/specs/daemon-log-file.md). */
let file: LogFile | null = null;

/** Rewrites every line before it is written: saved secrets' values are redacted (docs/specs/agent-secrets.md). */
export function setLogFilter(next: ((message: string) => string) | null): void {
  filter = next;
}

/** Also appends every line, redacted and timed, to `dir`/daemon.log; null stops it. */
export function keepLogIn(dir: string | null): LogFile | null {
  file = dir === null ? null : new LogFile(dir);
  return file;
}

export function log(message: string): void {
  const line = `[zomfy] ${filter ? filter(message) : message}`;
  process.stderr.write(`${line}\n`);
  file?.write(`${new Date().toISOString()} ${line}\n`);
}

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hostKindOf, type DirectoryHost, type HostReport } from '@zomfy/protocol'
import { HARNESS_HOME } from './harness-home.ts'
import { log } from './log.ts'

// The host directory (docs/specs/shared-host-identity.md): the hosts the desktop connects to, as it
// reports them to its own daemon, kept in host-directory.json. Pure functions over the list, so the
// store only orders the changes and writes the file.

const isReport = (v: unknown): v is HostReport =>
  typeof v === 'object' && v !== null && ['id', 'address', 'label', 'platform'].every((k) => typeof (v as Record<string, unknown>)[k] === 'string')

/** The list with `report` in its address's place (or added); `changed` when anything differs. */
export function withReport(hosts: readonly HostReport[], report: HostReport): { hosts: HostReport[]; changed: boolean } {
  const clean: HostReport = { id: report.id, address: report.address, label: report.label, platform: report.platform }
  const at = hosts.findIndex((h) => h.address === clean.address)
  if (at === -1) return { hosts: [...hosts, clean], changed: true }
  if (JSON.stringify(hosts[at]) === JSON.stringify(clean)) return { hosts: [...hosts], changed: false }
  return { hosts: hosts.map((h, i) => (i === at ? clean : h)), changed: true }
}

/** Whether another address reports the same id: a home copied to another machine, never rekeyed onto. */
export const sharesId = (hosts: readonly HostReport[], report: HostReport): boolean =>
  hosts.some((h) => h.id === report.id && h.address !== report.address)

/**
 * The name anyone may read: the desktop's own, except an SSH host's, which is its address
 * ("SSH: user@host:port"); that one goes by its host alone, the machine's name a phone paired with it
 * already knows, without the user or the port.
 */
export function publicLabel(report: HostReport): string {
  if (hostKindOf(report.address) !== 'ssh') return report.label
  const target = report.address.slice('ssh:'.length)
  return target.replace(/^[^@]*@/, '').replace(/:\d+$/, '')
}

/** What anyone may read: one entry per id, in the order first reported, with no address. */
export function directoryOf(hosts: readonly HostReport[]): DirectoryHost[] {
  const seen = new Set<string>()
  return hosts.flatMap((h) => {
    if (seen.has(h.id)) return []
    seen.add(h.id)
    return [{ id: h.id, label: publicLabel(h), platform: h.platform, kind: hostKindOf(h.address) }]
  })
}

export class HostDirectoryStore {
  private hosts: Promise<HostReport[]> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  /** `home` is for tests, which must never write the person's own directory. */
  constructor(private readonly home: string = HARNESS_HOME) {}

  private get file(): string {
    return join(this.home, 'host-directory.json')
  }

  list(): Promise<HostReport[]> {
    this.hosts ??= readFile(this.file, 'utf8').then(
      (text) => {
        const parsed: unknown = JSON.parse(text)
        return Array.isArray(parsed) ? parsed.filter(isReport) : []
      },
      (error) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log(`host directory: ${this.file} could not be read (${String(error)})`)
        return []
      }
    )
    return this.hosts
  }

  /** Records a host as reported; resolves with the list and whether it changed. */
  report(report: HostReport): Promise<{ hosts: HostReport[]; changed: boolean }> {
    const run = this.queue.then(async () => {
      const result = withReport(await this.list(), report)
      if (result.changed) {
        await mkdir(this.home, { recursive: true })
        const temp = `${this.file}.tmp`
        await writeFile(temp, JSON.stringify(result.hosts, null, 2))
        await rename(temp, this.file)
        this.hosts = Promise.resolve(result.hosts)
      }
      return result
    })
    this.queue = run.catch(() => undefined)
    return run
  }
}

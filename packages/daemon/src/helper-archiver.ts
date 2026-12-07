import type * as acp from '@agentclientprotocol/sdk'
import type { WorkflowRun } from '@zomfy/protocol'
import { archiveDue, isHelper } from './helper-archive.ts'
import { promptsSentBy, unmarkedMessages } from './person-wrote.ts'
import type { SessionRecord } from './session-registry.ts'

// Gathers what helper-archive.ts decides on and archives the helper threads it says are finished
// (docs/specs/archive-finished-helpers.md).

export interface HelperArchiverDeps {
  sessions: {
    all(): SessionRecord[]
    get(id: string): SessionRecord | undefined
    updateAll(ids: readonly string[], patch: Partial<SessionRecord>): void
    transcript(id: string): Promise<acp.SessionUpdate[]>
  }
  runs(): Promise<WorkflowRun[]>
  folderExists(folderId: string): boolean
  /** A turn, an ask or a Claude terminal has the thread now. */
  busy(sessionId: string): boolean
  /** Its launching thread has still to be told how its work went. */
  reportPending(thread: SessionRecord): boolean
  log(text: string): void
  now?: () => number
}

export class HelperArchiver {
  constructor(private readonly deps: HelperArchiverDeps) {}

  /** Archives every finished helper; returns their ids. */
  async sweep(): Promise<string[]> {
    const runsOf = threadRuns(await this.deps.runs())
    const now = (this.deps.now ?? Date.now)()
    const due = (thread: SessionRecord) =>
      archiveDue(
        {
          thread,
          busy: thread.status === 'working' || thread.status === 'needs-you' || goesOnByItself(thread) || this.deps.busy(thread.id),
          runs: runsOf.get(thread.id) ?? [],
          folderGone: thread.folderId !== null && !this.deps.folderExists(thread.folderId),
          reported: !this.deps.reportPending(thread)
        },
        now
      )
    await this.learnWhoWrote((thread) => due({ ...thread, personWrote: false }))
    // Asked again after the reading above: a turn may have started meanwhile.
    const ids = this.deps.sessions.all().filter(due).map((thread) => thread.id)
    this.deps.sessions.updateAll(ids, { archived: true, autoArchived: true })
    if (ids.length > 0) this.deps.log(`archived ${ids.length} finished helper thread(s)`)
    return ids
  }

  /** Threads from before the daemon noted who wrote in them, read once; only those that would go. */
  private async learnWhoWrote(wouldGo: (thread: SessionRecord) => boolean): Promise<void> {
    const unknown = this.deps.sessions.all().filter((t) => t.personWrote === undefined && isHelper(t) && wouldGo(t))
    if (unknown.length === 0) return
    const sent = new Set<string>()
    const unmarked = new Map<string, string[]>()
    const parents = unknown.flatMap((t) => (t.parentId && this.deps.sessions.get(t.parentId) ? [t.parentId] : []))
    for (const id of new Set([...parents, ...unknown.map((t) => t.id)])) {
      const transcript = await this.deps.sessions.transcript(id)
      for (const text of promptsSentBy(transcript)) sent.add(text)
      unmarked.set(id, unmarkedMessages(transcript))
    }
    const wrote = new Set(unknown.filter((t) => unmarked.get(t.id)!.some((text) => !sent.has(text))).map((t) => t.id))
    // One the person wrote in while this read is theirs already.
    const still = unknown.map((t) => t.id).filter((id) => this.deps.sessions.get(id)?.personWrote === undefined)
    this.deps.sessions.updateAll(still.filter((id) => wrote.has(id)), { personWrote: true })
    this.deps.sessions.updateAll(still.filter((id) => !wrote.has(id)), { personWrote: false })
  }
}

function goesOnByItself(thread: SessionRecord): boolean {
  return !!thread.autoResume || (thread.background?.tasks.length ?? 0) > 0 || (thread.background?.wakeUps.length ?? 0) > 0
}

/** The runs each thread worked in. The chat a run was started from is not one of its threads. */
function threadRuns(runs: WorkflowRun[]): Map<string, WorkflowRun[]> {
  const byThread = new Map<string, WorkflowRun[]>()
  for (const run of runs) {
    const ids = new Set([...run.steps.flatMap((s) => s.sessionIds), ...Object.values(run.sessionsByNode).flat(), ...(run.handover?.sessionIds ?? [])])
    if (run.originSessionId) ids.delete(run.originSessionId)
    for (const id of ids) byThread.set(id, [...(byThread.get(id) ?? []), run])
  }
  return byThread
}

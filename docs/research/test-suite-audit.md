---
type: Research
title: "Test suite audit: time, flakiness and overlap"
description: "Per-file times of every package's tests, the tests that failed on a busy machine and why, what the slow daemon files exercise, the fast/full split, and candidates for deletion (duplicates and tests that pin implementation details)."
status: draft
tags: [testing, ci, performance, flakiness]
generated: { by: "claude-code/opus-5.5", at: "2026-12-04T00:00:00Z" }
---

# Test suite audit

Status: measured and partly fixed, 2026-12-04, on branch `test/test-audit`. Nothing was deleted. The
characterization suites ([baseline](../refactor/baseline.md)) were not touched.

The complaint was "too many tests". What was observed was narrower: `packages/daemon`'s `bun test`
takes 5–6 minutes (13–15 under load), and tests fail by timeout on a busy machine, so releases stop
and workers re-run and dismiss failures, which hides real breakage. Most of the time is in a few
files, and most of the timeouts had one cause in bun itself.

# How it was measured

- `bun scripts/test-times.ts <package> --runs N [--parallel N] [--filter a,b] [-- <bun test args>]`
  runs each test file of a package alone, N times, and prints wall time, tests and failures per file.
- Per-test times: `bun test --reporter=junit --reporter-outfile=<file> <file>`.
- The machine: Windows 11, 14 cores, with two other agents working throughout, so it was never quiet.
  Absolute numbers swing by up to 2× between runs (the same two files took 412 s and 211 s an hour
  apart); compare numbers from the same table only. Before/after comparisons were made side by side
  in one run (old copies of the test files next to the new ones).
- Load: two to four files at once (`--parallel`). Synthetic CPU load was not used, to leave the other
  workers alone.

# Totals

| Package | Command | Before | After |
|---|---|---|---|
| `packages/daemon` | `bun test` (688 tests, 82 files) | 726 s, 4 failures (busy machine) | 367 s, 0 failures (busy machine; load differs between the two runs) |
| `packages/daemon` | `bun run test:fast` (new; 555 tests, 71 files) | – | 62 s (busy machine) |
| `packages/daemon` | sum of each file alone | 470 s | – |
| `apps/desktop` | `bun test` (582 tests, 78 files) | 8.7 s | unchanged |
| `packages/relay-contract` | `bun test` (76 tests, 4 files) | 0.5 s | unchanged |
| `apps/relay` | `bun run test`: workerd suite (124 tests, 9 files) + local launcher (15 tests, 2 files) | 59 s + 40 s wall (34 s + 24 s of tests) | unchanged |

Only the daemon is a problem. The desktop's slowest file is 1.3 s; the relay's slowest tests are two
3.4 s reply round trips (Discord, Slack) and the local launcher's real `wrangler` starts (15.7 s, 7.1 s).

# The slowest 20 daemon files

Each file alone, minimum and maximum of two runs, before the changes below.

| # | File | min s | max s | Tests | What it exercises |
|---|---|---|---|---|---|
| 1 | `split-work.test.ts` | 146.6 | 173.7 | 35 | real git: a repository and a worktree made per test (also for its 12 pure tests), two part worktrees, commits, merges, branch deletion |
| 2 | `split-coordinator.test.ts` | 127.4 | 163.3 | 24 | the same, through the coordinator: holds, stops, restarts, the report turn; 10 ms polls |
| 3 | `repo-layout.test.ts` | 39.5 | 43.9 | 19 | real git: three nested repositories (once), worktrees, junctions, finishing, the sweep |
| 4 | `worktree-cleanup.test.ts` | 29.7 | 41.9 | 7 | real git: worktrees made through `WorkspaceManager` and swept; folder sizes measured |
| 5 | `protocol-stream.test.ts` | 14.6 | 15.0 | 1 | characterization suite: a whole daemon and fake ACP agent processes in a child `bun test` |
| 6 | `bot-service.test.ts` | 9.6 | 9.9 | 48 | in-process fake relay over a WebSocket; one test waits out the real 3 s activity throttle |
| 7 | `worktree-finish.test.ts` | 9.3 | 11.3 | 4 | real git: worktrees merged and removed |
| 8 | `harness-agent-external.test.ts` | 7.6 | 8.9 | 1 | a whole daemon with external agents in a child process |
| 9 | `workspace-remove.test.ts` | 7.1 | 7.3 | 4 | real git: worktrees removed with their branches |
| 10 | `lsp-manager.test.ts` | 6.7 | 10.9 | 20 | a fake language server process per test; crashes, restarts, idle and silence timers (300–400 ms) |
| 11 | `acp-agent-session.test.ts` | 6.4 | 10.7 | 15 | a fake ACP or Codex app-server process per test |
| 12 | `worktree-include.test.ts` | 5.7 | 10.0 | 3 | real git: worktrees with copied ignored files |
| 13 | `phone-relay.test.ts` | 5.5 | 8.0 | 11 | pairing, relay link and end-to-end handshake over real local sockets |
| 14 | `workflow-stop.test.ts` | 5.0 | 5.4 | 1 | a real check command process; 4.2 s of fixed sleeps |
| 15 | `workspace-text-files.test.ts` | 4.9 | 7.6 | 22 | encoding detection over several MB of generated text |
| 16 | `worktree-merge-target.test.ts` | 4.6 | 5.4 | 2 | real git merges |
| 17 | `bundled-skills.test.ts` | 3.6 | 6.4 | 5 | copies the bundled skills folder |
| 18 | `connector-client.test.ts` | 3.4 | 4.3 | 16 | pairing over HTTP and the relay link over a WebSocket |
| 19 | `agent-conversations.test.ts` | 3.3 | 4.6 | 15 | conversation import with real files; one scripted ACP agent process |
| 20 | `git-repositories.test.ts` | 3.1 | 4.8 | 3 | real git |

The two split files were 58 % of the suite. In them the per-test setup alone (git init, four
`git config`, add, commit, worktree add, then deleting the folder) took about 2 s; a pure test of
`planSplit` paid it too. The rest of each test is the product's own git work (two worktrees, commits,
a merge each, removals), 5–10 s on a busy machine.

Files 21–82 take 0.0–2.9 s each, 50 s together.

# Flaky tests and their causes

## Cause 1: the preload's 30 s timeout reaches only the first file

`packages/daemon/test-setup.ts` set `setDefaultTimeout(30_000)` for every file, its comment said. In
bun 1.4.4 it applies to the first test file of a run only; every later file is back on bun's 5 s
(checked with two copies of a 7 s test: the first passed, the second timed out at 5000 ms). Neither a
`timeout` key in `bunfig.toml` nor calling it again from a preload `beforeAll`/`beforeEach` helps;
only `bun test --timeout` or a `setDefaultTimeout` in the file itself does.

So in CI and every full run, every file without its own `setDefaultTimeout` ran on 5 s, while the
same file run alone (as a worker checking a failure does) ran on 30 s and passed. That is why these
failures looked random and were dismissed. Fifteen files already declared 30 s themselves, each added
after a failure (`bot-service`, `agent-conversations`, `workspace-text-files`, the git files).

Files that drive real processes, sockets or git and had no timeout of their own: `lsp-manager`,
`connector-client`, `phone-relay` (whole files) and the two real-git tests of `hosting-accounts`
(3.2 s alone). They now declare 30 s with the reason. Raising the timeout is the fix here because the
work is inherently long (process starts on Windows) and the checks are unchanged. The preload stays:
it covers single-file runs, including the characterization runners' child processes, which run one
file each. Its comment now says what it does. Plain-logic files keep 5 s so a hang there fails fast.

## Cause 2: tests that depended on wall-clock speed

| Test | Seen | Cause | Fix | Check kept |
|---|---|---|---|---|
| `lsp-manager` › a window that goes silent loses its servers | failed in a full run (2.9 s, `sessionCount` 0) | real 150 ms sleeps between keep-alives against a 400 ms TTL; a busy machine stretched one past the TTL | `LanguageServerManager` takes an optional clock (`now`); the test moves it by 150 per call and 400 at the end. The real sleeps only give the sweeper turns | same assertions; a mutation (keep-alive ignored) fails it |
| `split-coordinator` › says where each part is | timed out (36 s) in a full run | waited at most 3 s (300 × 10 ms) for real git to finish one part; then never released its gate, so the split hung | waits on the condition (bounded by the test's 30 s); the gate is released in `finally` | same assertions |
| `split-coordinator` › does not split while a move…, › a late yes… | timed out (31 s) in the same run | not their own fault: `afterEach` waited on the split the test before left hanging, and `made` was cleared only after that wait | `afterEach` takes the list first | – |
| `split-coordinator` › a stop reaches a helper whose turn had not registered yet | failed alone (1 of 4 runs) | the stop had to land inside a 150 ms sleep, after a 1 s capped wait for real git to create both helpers | the helpers' turns wait on a gate the test opens after the stop; the helper waits on the abort event, not 300 × 10 ms | stronger: a mutation (the watch never aborts) fails it with 0 of 2 aborted |
| `split-coordinator` › a deleted chat…, › a turn waiting on the merge… | not seen; same pattern | 1 s and 4 s capped polls on real git | wait on the condition | same |
| `split-coordinator` › merges nothing while any chat has a turn running | cannot fail, which is the problem | slept 400 ms right after the call: on a busy machine the parts were not even done, so a broken hold passed | waits until both parts are done, then 400 ms (forty polls) | stronger |
| `workflow-stop` › Stop kills a running check command | 5.4 s alone: over 5 s in any full run before it had its 15 s | fixed 700 ms for the command to start and 3.5 s to see if it wrote a marker | the command writes its pid when it runs; the test stops then and waits for that process to be gone (`process.kill(pid, 0)`) | stronger: a Stop that leaves the process running now fails (mutation checked) instead of passing on a slow machine; 0.8 s |
| `connector-client` › drops a link that stops answering pings | reported ("relay link ping") | `pingIntervalMs: 40` also sets the challenge deadline (2 × interval = 80 ms); a busy machine missed it and the link redialled until the 5 s test timeout | 250 ms interval; only drops after the hub goes silent count | stronger (an early spurious drop cannot pass it) |
| `phone-relay` › revoking closes the relay connection… | slow, not failing | `TestPhone.connect` only rejected on its 3 s timer, so proving a refused connect took 3 s | rejects on the close itself (the close code is still asserted) and clears its timer | same; the file 5.5 s → about 2.5 s |

## Reported but not reproduced

None of these failed in 4 × (4 files at once, 5 s timeout) or 3 × (2 at once) runs of
`lsp-manager`, `connector-client`, `phone-relay`, `bot-service`, `hosting-accounts`,
`agent-conversations`, `split-store`, `workspace-text-files`, `child-reports`, `claude-turn-*`,
`acp-agent-session`, `remote-gateway`, `harness-agent-external`, `workflow-stop`.

- `bot-service`, `agent-conversations`, the large-file test (`workspace-text-files`): failed when
  they ran on 5 s (cause 1); each got its own 30 s in an earlier commit. Their `eventually(…, 5000)`
  bounds remain; they would fail only if one step (a hello, a reply) took over 5 s.
- `SplitStore` restart: `split-store.test.ts` is plain file I/O (0.2 s). The failures seen under that
  name were the `split-coordinator` restart tests, which share cause 2.
- `git credential helper` (`hosting-accounts`): about fifteen real git commands, 3.2 s alone, on 5 s
  in full runs (cause 1).
- Relay `linear.test.ts` › signatures: asserts the hook answered in under 20 s (raised from a lower
  bound after CI failures). It cannot tell anything apart: the hook waits on the work through
  `within(…, 3000)`, so it answers within 3 s whatever the work does, and in that test no host is
  paired. A deterministic replacement needs the fake Linear API to never answer (a hang mode in
  `test/fake-apis.mjs`) and then asserts the 200; left as a proposal.

## Residual timing assumptions (not changed)

- `phone-relay`, `remote-gateway` › revoking closes … within 1 s: assert `Date.now() - started < 1000`.
  The spec promises "within 1 s"; on a heavily loaded machine a local close can still take longer.
- `bot-service` › at most one activity per 3 seconds: waits out the real 3 s throttle
  (`limits.activityThrottleMs`); the timer is not injectable (`deps.now` is, the `setTimeout` is not).
- `child-reports.test.ts` has twenty 30–170 ms sleeps around its own timers; it did not fail in any run.
- bun 1.4.4 has fake timers (`jest.useFakeTimers`), but `Bun.sleep` hangs under them, so they do not
  mix with the real sockets and processes these tests use.

# After

Side by side in one run (old copies next to the new files, so the same load):

| File | Before (min of 2) | After (min of 2) |
|---|---|---|
| `split-work.test.ts` | 137.7 s | 95.2 s |
| `split-coordinator.test.ts` | 100.4 s | 74.6 s |
| `workflow-stop.test.ts` | 4.9 s | 0.8 s |
| `phone-relay.test.ts` | 5.5 s | 2.3–3.9 s |

The split files now copy one template repository per file (`git-repo.fixture.ts`) instead of making
one per test; the per-test setup floor fell from about 2 s to 0.4 s. The full `bun test` after all
changes: 367 s, 680 passed, 8 skipped (the wrangler file), 0 failed, against 726 s with 4 failures
before; both on a busy machine, so only the side-by-side table above is a like-for-like comparison.

# Parallel run

Tried on branch `test/parallel-daemon-tests` (2026-12-04), at the person's request. bun 1.4.4's
`bun test --parallel=<N>` runs the files in N worker processes, each file in a fresh global
(`--parallel` implies `--isolate`); `--timings=<file>` starts the slowest files first and
`--update-timings` writes the file. On that branch CI runs the daemon with
`bun test --parallel=4 --timings=test-timings.json` (the runner has four cores); development still
runs `bun test`.

A side effect: under `--parallel` the preload runs for every file, so its 30 s default reaches every
file (checked with three copies of a 7 s test, all passed). Cause 1 above does not apply there.

## Results

| Where | Run | Wall time | Failures |
|---|---|---|---|
| CI, development, serial `bun test` | the seven latest successful runs (2026-12-03 to 04) | 151–204 s, median 180 s (daemon step) | 0 |
| CI, this branch, `--parallel=4` | 1st | 68 s | 1: protocol-stream (below) |
| CI, this branch, `--parallel=4` | 2nd (re-run) | 71 s | 0 |
| CI, this branch with the race fix from development, `--parallel=4` | 3rd and 4th (2026-12-04) | 69 s, 56 s | 0 |
| local, serial `bun test` | same session as the runs below | 411 s | 0 |
| local, `--parallel=4` | 1 (no timings file) | 215 s | 0 |
| local, `--parallel=4` | 2 (writing timings) | 167 s | 0 |
| local, `--parallel=4` | 3 (busy: the other workers) | 272 s | 4 (below) |
| local, `--parallel=4` | 4 (busy: the relay suite run twice alongside) | 285 s | 1 (below) |
| local, `--parallel=4` | 5 (after the fixes) | 199 s | 0 |

The local machine has 14 cores and was shared with two other agents throughout, so local times swing
widely; CI is the cleaner comparison: 180 s → about 70 s for the daemon step.

## Failures in parallel, and their causes

None came from tests sharing ports, folders, env or cwd: every test makes its own temp folder, and
the fake servers listen on port 0. All came from timing under the extra load:

| Test | Run | Cause | Fixed |
|---|---|---|---|
| `bot-service` › a send waits for the person's own turn | local 4 | `eventually(…, 5000)`: a bot reply took over 5 s under load. The 2–5 s bounds in `eventually()` and the test phone were never the behaviour under test | yes: `eventually()` waits up to 20 s by default, only to name a hang; the two deadlines that are the behaviour (a revoke closes within 1 s) keep their bound |
| `split-coordinator` › says where each part is; `split-work` › what a helper staged itself… | local 3 | real git under 4 workers: up to 28 s per test (3–10 s alone), over the 30 s timeout | yes: 60 s for the two files, as `repo-layout` and `worktree-cleanup` already had; `reported()` waits on its condition, not a 20 s capped poll |
| `harness-home` › copies and marks…, › migrates on start… | local 3 (once in 7 parallel runs; 0 of 8 alone) | synchronous `renameSync` of a folder just written: the OS held it for up to 4.8 s with four processes writing (measured with a probe script; bun itself throws EPERM within 150 ms on a held handle, and Defender's real-time scan is off here, so it is something else on this machine watching new files). The tests are synchronous, so they blocked 60 s past their timeout | no: nothing is shared between tests, and the check is the real rename. The product does the same rename at daemon start, so a start can stall the same way |
| protocol-stream (characterization) › prompt and stream, › title | CI 1st | **a real ordering race in the daemon.** `emit()` (`harness-agent.ts`) appends each agent update to the transcript on disk (`sessions.record`) before broadcasting it, while the `session/prompt` reply goes out as soon as the agent answers. On a normal disk the reply therefore goes out while the last chunk is still being written, and the suite's `stream` part pins that: reply, then the last `agent_message_chunk`. A busy disk let the chunk through first and flipped it. (The first version of this table had the direction the wrong way round.) | decided: fixed in the daemon on `fix/prompt-response-after-last-update` (below) |

## Recommendation

Parallel runs cut CI's daemon step from about 3 minutes to about 70 seconds, with nothing skipped and
no check weakened. Before development adopts it, the protocol-stream race needs a decision, because
the extra load makes it show up in CI (1 of 2 runs) where it was latent before:

1. Fix the daemon: a session's `session/prompt` reply waits for that session's pending `emit()`s, so a
   client never hears the turn ended before its last chunk.
2. Or decide that the order is not behaviour and have the suite's owner leave the agent's chunks out
   of `stream`'s order against the replies, as `order` already does.

Running protocol-stream outside the parallel pool would hide the race, not fix it.

Decided 2026-12-04: option 1, on branch `fix/prompt-response-after-last-update`
([spec](../specs/turn-reply-after-its-updates.md)). The baseline pinned the old order, so its
snapshot changes with the fix (each of the seven prompt replies moves after the turn's last chunk;
`order` and `broadcasts` stay); that snapshot update waits for the person's agreement. This branch
stays unmerged until the fix is in development.

## Product issue: renaming the legacy home can stall the daemon's start

`migrateLegacyHome` (`harness-home.ts`) moves `~/.acp-harness` to `~/.zomfy` with a synchronous
`renameSync` at daemon start, retrying five times with 200 ms synchronous sleeps, then copies.
Measured on the development machine (Windows 11, Defender's real-time scan off) with a probe that
writes a small folder and renames it at once, four processes in parallel, 60 rounds each: the worst
rename took 1.8–4.8 s per process, while a failing rename (missing parent) took at most 63 ms and
`cpSync` at most 90 ms. bun itself throws EPERM within about 150 ms on a folder whose file it holds
open, so the wait is in the OS (something on the machine that watches newly written files). In the
parallel test run the two migration tests blocked for 60 s. At daemon start the same call is
synchronous, so a stall there freezes the whole daemon before it listens; a folder written long
before the start is less likely to be held, which is the usual case. Not fixed: the person decided
to note it for now. Possible fixes: the asynchronous `rename` with a bounded retry, or copying
straight away when the rename does not succeed within a short time.

# Fast and full sets

Implemented (no decision needed): `bun run test:fast` in `packages/daemon` runs `bun test` without the
files listed in `packages/daemon/slow-tests.txt`, each with its reason. They are the eleven files over
5 s alone that drive real git or processes: `split-work`, `split-coordinator`, `repo-layout`,
`worktree-cleanup`, `worktree-finish`, `workspace-remove`, `worktree-include`, `protocol-stream`,
`harness-agent-external`, `lsp-manager`, `acp-agent-session`. 555 of 688 tests, 62 s on a busy machine.
**CI is unchanged: it runs `bun test`, every file.**

Proposed, for the person to decide:

1. **Run files in parallel.** Tried: see [Parallel run](#parallel-run).
2. **Make `test:fast` the documented local default** in AGENTS.md ("before you say the work is done"
   stays the full set), and keep CI on the full set.
3. **Pass `--timeout 30000` in CI and a `test` script** instead of per-file `setDefaultTimeout`, if
   the person prefers one place for it; the per-file declarations say why each file needs it, which
   the flag does not.
4. **The remaining split time is the product's git work.** Halving it further means testing the merge
   planning against a fake git port and keeping a handful of real-git end-to-end tests; that is a
   refactor of `split-work.ts`'s seams, best done with the refactor's adapters step.

# Candidates for deletion (nothing deleted)

Found by reading every daemon and desktop test file against the two characterization suites; the
person decides after the refactor.

## Duplicates

| Test | Overlaps with | Overlap |
|---|---|---|
| `acp-agent-session.test.ts:48` a Stop ends the turn through the agent | protocol-stream `cancel` scenario (same fake-agent script; also pins the notice and the order) | full |
| `harness-agent-external.scenario.ts:161` titles: first prompt, agent title, rename | protocol-stream `title` (same prompts); its extra (agent title after a rename ignored) is `thread-title.test.ts:77` | full together |
| `harness-agent-external.scenario.ts:148` instructions before the first ACP prompt | protocol-stream `prompt and stream` (full instruction text) | near full (Codex there, goose in the suite) |
| `apps/desktop/tests/sends-in-flight.test.ts:6, 14, 23` | desktop baseline steps 05b, 05c, 05f | partial (`:31`, `:39` are not in the baseline) |
| `apps/desktop/tests/replay-splice.test.ts:17` | desktop baseline step 03 | partial (`:22`, older daemon, is not) |
| `agent-switch.test.ts:73` handoff text format | `agent-handoff.test.ts:55`, which owns the format | partial |
| `thread-title.test.ts:71` `promptTitle` | protocol-stream `title` | partial (the 40-character cut is unique) |
| `phone-relay.wrangler.test.ts:105, 115, 129, 138, 168` | `phone-relay.test.ts:117, 234, 149, 198, 183` | partial; the wrangler file runs against a real `wrangler dev` and is skipped unless its env vars are set, so it costs nothing in CI |
| `phone-relay.test.ts:183` revoke within 1 s | `remote-gateway.test.ts:240` (same over the LAN) | partial |
| `threads-under-projects.test.ts:48`, `glow-cache-expiry.test.ts:31` | each other (`rowGlows('your-turn','idle')`) | partial |
| `apps/relay/test/hub.test.ts:56, 66, 72` | `features.test.ts:40, 12, 25` (`/health` holds no secret; configured sources) | partial |

The desktop `turn-taking` and `chat-list` unit tests overlap the baseline's selector snapshots, but
the baseline uses one fixed data set and the unit tests cover the edge cases: keep them.

## Tests that pin implementation details

Each would break on a behaviour-preserving refactor. Protocol messages, files other versions read
and spec'd texts are contracts, not details, and are not listed.

| Test | Pins | Could assert instead |
|---|---|---|
| `lsp-manager.test.ts:105, 126, 134, 141, 149, 184, 198, 218, 237` | `manager.sessionCount`, a getter "for tests" | the sessions in `open()`'s result, `state` events, or the fake server answering |
| `apps/desktop/tests/lsp-documents.test.ts` (15 tests) | `mock.module` of `@/session-store` with a stub of the store's shape and path (the recorded `_harness/lsp/*` requests are protocol, fine) | drive it through the baseline's `fake-daemon.ts` and the real stores; breaks with the threads-store move |
| `agent-switch.test.ts:73, 97, 131, 155, 164, 193, 209` | record fields `publicInfo` hides (`handoffContext`, `agentSessionIds`, `claudeSessionId`) and call counts on injected collaborators | what the agent receives next, the `SessionInfo`, the transcript notices |
| `agent-conversations.test.ts:263, 296, 315, 360, 380, 408, 424, 527, 541, 564, 582` | the same hidden record fields after an import | the first prompt the agent gets; whether it reopens natively or by handoff |
| `thread-title.test.ts:77, 91, 105, 114, 244` | `record.autoTitleSource` (stripped by `publicInfo`) | the title behaviour that follows, which the same tests also check |
| `bot-service.test.ts:759, 425`, the `connector` getter (162, 607) | `deliveries.prompts.waiting()`, `deliveries.idle()`, "for tests" | Hub acks and events (`hub.acksFor`, `hub.eventsOf`) |
| `split-store.test.ts:32` | the `running` key inside `splits.json` | line 33 already checks the observable: a reload hands back nothing |
| `apps/relay/test/hub.test.ts:286`; `hub.test.ts:97`; `phone.test.ts:143`; `discord.test.ts:147` | the Hub's internal SQL rows, private `env`, `phones`, storage key `commands` | the `expired` ack after the alarm; the next connect refused or accepted; the fake Discord's registered commands |
| `apps/relay/test/webhooks.test.ts:157, 185` | rewrites internal tables (`webhook_calls`, `due`, `setup_codes`) to move time | an injected clock; acceptable as a seam until then |
| `apps/desktop/tests/composer-waiting-glow.test.ts:27` | a regex over the CSS source's formatting | a looser match, or the computed style in a preview |
| `apps/desktop/tests/host-snapshots.test.ts:15` | the 1 s write debounce, through a fixed `Bun.sleep(1100)` (the `zomfy.*-snapshots.v1` keys are a contract) | wait for the write, or inject the debounce |
| `acp-agent-session.test.ts:11`, `agent-switch.test.ts:10`, `agent-conversations.test.ts:162, 167` | `mock.module('./chat-agent-launch-specs.ts')` by path: if the adapters step moves the file the mock silently stops applying and real agents would launch | an injected launch-spec seam |

Borderline, deliberate seams: `sends-in-flight` and `replay-splice` (helpers behind behaviour the
baseline pins; deletable if a refactor replaces the helpers); `stable-store-lists.test.ts:46, 51, 61`
and `transcript-builder.test.ts:43` (referential identity, a React memo contract). Not flagged: SDK
injection seams (`useQueryForTests`), on-disk migration tests, outbox and catalog formats. No test
asserts log text; no snapshot outside the baselines.

Counts: about 15 tests in the duplicate list (3 full or near full), about 60 in the
implementation-detail list (about 45 clear).

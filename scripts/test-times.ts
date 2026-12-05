// Runs each bun test file of a package alone, several times, and prints per-file wall time,
// test counts and failures as JSON lines and a sorted table. Used for docs/research/test-suite-audit.md.
//
//   bun scripts/test-times.ts packages/daemon [--runs 2] [--filter lsp] [--parallel 2] [-- --timeout 5000]
//
// --parallel N runs N files at once (a rough "busy machine" condition); default 1. --filter takes a
// comma-separated list of substrings. Arguments after `--` go to `bun test`.
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const all = process.argv.slice(2)
const dash = all.indexOf('--')
const args = dash >= 0 ? all.slice(0, dash) : all
const extra = dash >= 0 ? all.slice(dash + 1) : []
const pkg = args[0]
if (!pkg) throw new Error('usage: bun scripts/test-times.ts <package dir> [--runs N] [--filter s] [--parallel N]')
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const runs = Number(flag('--runs', '2'))
const filter = flag('--filter', '')
const parallel = Number(flag('--parallel', '1'))

function testFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...testFiles(full))
    else if (/\.test\.tsx?$/.test(entry)) out.push(full)
  }
  return out
}

type Result = { file: string; run: number; ms: number; pass: number; fail: number; code: number; failed: string[] }

async function runOne(file: string, run: number): Promise<Result> {
  const rel = './' + relative(pkg, file).replaceAll('\\', '/')
  const started = performance.now()
  const proc = Bun.spawn(['bun', 'test', ...extra, rel], { cwd: pkg, stdout: 'pipe', stderr: 'pipe' })
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()])
  const code = await proc.exited
  const ms = Math.round(performance.now() - started)
  const text = out + err
  const pass = Number(/(\d+) pass/.exec(text)?.[1] ?? 0)
  const fail = Number(/(\d+) fail/.exec(text)?.[1] ?? 0)
  const failed = [...text.matchAll(/^\(fail\) (.+)$/gm)].map((m) => m[1].trim())
  return { file: rel, run, ms, pass, fail, code, failed }
}

const filters = filter.split(',').filter(Boolean)
const files = testFiles(pkg)
  .filter((f) => filters.length === 0 || filters.some((s) => f.replaceAll('\\', '/').includes(s)))
  .sort()
const results: Result[] = []
for (let run = 1; run <= runs; run++) {
  const queue = [...files]
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const r = await runOne(f, run)
        results.push(r)
        console.log(JSON.stringify(r))
      }
    }),
  )
}

const byFile = new Map<string, Result[]>()
for (const r of results) byFile.set(r.file, [...(byFile.get(r.file) ?? []), r])
const rows = [...byFile].map(([file, rs]) => ({
  file,
  min: Math.min(...rs.map((r) => r.ms)),
  max: Math.max(...rs.map((r) => r.ms)),
  tests: Math.max(...rs.map((r) => r.pass + r.fail)),
  fails: rs.filter((r) => r.code !== 0).length,
}))
rows.sort((a, b) => b.min - a.min)
console.log('\n| file | min s | max s | tests | failed runs |\n|---|---|---|---|---|')
for (const r of rows) console.log(`| ${r.file} | ${(r.min / 1000).toFixed(1)} | ${(r.max / 1000).toFixed(1)} | ${r.tests} | ${r.fails}/${runs} |`)
console.log(`\ntotal of minimums: ${(rows.reduce((s, r) => s + r.min, 0) / 1000).toFixed(1)} s`)

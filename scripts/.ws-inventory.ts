// Inventory of identifiers containing "workspace" (any case): per name, its count, files and areas.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = process.cwd()
const DIRS = ['packages/protocol/src', 'packages/daemon/src', 'apps/desktop/src', 'apps/desktop/tests', 'apps/relay/src', 'packages/relay-contract/src', 'apps/mobile/app', 'apps/mobile/src']
function files(dir: string): string[] {
  const out: string[] = []
  let names: string[] = []
  try { names = readdirSync(join(ROOT, dir)) } catch { return out }
  for (const n of names) {
    const rel = `${dir}/${n}`
    if (statSync(join(ROOT, rel)).isDirectory()) { if (n !== 'node_modules') out.push(...files(rel)) }
    else if (/\.tsx?$/.test(n) && !n.endsWith('.d.ts')) out.push(rel)
  }
  return out
}
type Entry = { count: number; files: Record<string, number> }
const names: Record<string, Entry> = {}
const strings: Record<string, Entry> = {}
for (const f of DIRS.flatMap(files)) {
  const text = readFileSync(join(ROOT, f), 'utf8')
  // Strip string literals into their own table; identifiers from the rest.
  const strRe = /(['"`])((?:\\.|(?!\1).)*?)\1/g
  for (const m of text.matchAll(strRe)) {
    if (!/workspace/i.test(m[2])) continue
    const e = (strings[m[2]] ??= { count: 0, files: {} }); e.count++; e.files[f] = (e.files[f] ?? 0) + 1
  }
  const code = text.replace(strRe, '""')
  for (const m of code.matchAll(/\b[A-Za-z_$][\w$]*\b/g)) {
    if (!/workspace/i.test(m[0])) continue
    const e = (names[m[0]] ??= { count: 0, files: {} }); e.count++; e.files[f] = (e.files[f] ?? 0) + 1
  }
}
const fileNames = DIRS.flatMap(files).filter((f) => /workspace/i.test(f.split('/').pop()!))
writeFileSync(join(ROOT, 'scripts/.ws-inventory.json'), JSON.stringify({ names, strings, fileNames }, null, 1))
console.log(Object.keys(names).length, 'names;', Object.keys(strings).length, 'strings;', fileNames.length, 'files named')

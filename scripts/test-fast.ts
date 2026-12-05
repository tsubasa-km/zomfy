// `bun run test:fast`: the package's tests without the files listed in its `slow-tests.txt`, for a
// quick run while working. CI runs `bun test`, every file. Extra arguments go to `bun test`.
//
// slow-tests.txt holds one test file per line, relative to the package, each with a `#` comment
// saying why it is slow; blank lines and comment lines are skipped. docs/research/test-suite-audit.md
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const listFile = join(process.cwd(), 'slow-tests.txt')
if (!existsSync(listFile)) throw new Error(`No slow-tests.txt in ${process.cwd()}`)

const slow = readFileSync(listFile, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.replace(/#.*/, '').trim())
  .filter(Boolean)
for (const file of slow) {
  if (!existsSync(join(process.cwd(), file))) throw new Error(`slow-tests.txt names ${file}, which does not exist`)
}

const args = ['test', ...slow.flatMap((file) => ['--path-ignore-patterns', file]), ...process.argv.slice(2)]
console.log(`Leaving out ${slow.length} slow test files (slow-tests.txt); CI runs them all.`)
const child = Bun.spawn(['bun', ...args], { stdio: ['inherit', 'inherit', 'inherit'] })
process.exit(await child.exited)

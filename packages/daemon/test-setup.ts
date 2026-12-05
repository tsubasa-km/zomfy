import { setDefaultTimeout } from 'bun:test'

// bun 1.4 applies a preload's default timeout to the first test file of a run only; every later file
// is back on bun's 5 s. So this covers a file run on its own (and the scenario runners' child
// processes, which run one file each), and nothing else. A file whose tests drive real git,
// processes or sockets declares its own `setDefaultTimeout` at the top, with the reason; a file of
// plain logic keeps the 5 s, so a test that hangs there fails fast. docs/research/test-suite-audit.md
setDefaultTimeout(30_000)

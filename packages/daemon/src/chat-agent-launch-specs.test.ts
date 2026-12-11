import { expect, test } from 'bun:test'
import { COMMAND_CODE_ACP_PROBE, commandCodeBinaries } from './chat-agent-launch-specs.ts'

// Command Code's binary names and ACP probe (docs/specs/command-code-agent.md): one npm program
// under four names, of which bare `cmd` is cmd.exe on native Windows.

test('native Windows leads with cmdc and never probes cmd.exe; other hosts lead with cmd', () => {
  expect(commandCodeBinaries('win32')).toEqual(['cmdc', 'command-code', 'commandcode'])
  expect(commandCodeBinaries('win32')).not.toContain('cmd')
  for (const platform of ['linux', 'darwin']) {
    expect(commandCodeBinaries(platform)).toEqual(['cmd', 'command-code', 'commandcode'])
  }
})

test('the ACP probe matches how command-code 1.96.1 lists its acp subcommand', () => {
  const helpLine = '  cmd acp                     Run as an ACP agent over stdio (for Zed, etc.)'
  expect(COMMAND_CODE_ACP_PROBE.test(helpLine)).toBe(true)
  expect(COMMAND_CODE_ACP_PROBE.test('  cmdc acp                    Run as an ACP agent over stdio')).toBe(true)
  expect(COMMAND_CODE_ACP_PROBE.test('  cmd login                   Login with Command Code account')).toBe(false)
})

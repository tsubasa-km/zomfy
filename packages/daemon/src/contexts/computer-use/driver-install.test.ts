import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { driverFolder, installDriver, installedDriverPath, locateDriver, parseDriverVersion } from './driver-install.ts'
import { CUA_DRIVER_VERSION, driverAsset } from './pin.ts'

// docs/specs/computer-use.md, "Obtaining and pinning Cua Driver" (decision 7).

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'zomfy-cua-'))
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher('sha256').update(bytes).digest('hex')

test('parseDriverVersion reads `cua-driver X.Y.Z`', () => {
  expect(parseDriverVersion('cua-driver 0.73.7\n')).toBe('0.73.7')
  expect(parseDriverVersion('something else')).toBeNull()
  expect(parseDriverVersion(null)).toBeNull()
})

test('the pin has a Windows asset per architecture with a SHA-256', () => {
  for (const arch of ['x64', 'arm64']) expect(driverAsset(arch)?.sha256).toMatch(/^[0-9a-f]{64}$/)
  expect(driverAsset('ia32')).toBeNull()
})

describe('locateDriver', () => {
  test('uses the installed pinned driver first', async () => {
    await mkdir(driverFolder(home), { recursive: true })
    await writeFile(installedDriverPath(home), '')
    const located = await locateDriver({ home, PATH: '', versionOf: async () => `cua-driver ${CUA_DRIVER_VERSION}` })
    expect(located).toEqual({ state: 'installed', version: CUA_DRIVER_VERSION, path: installedDriverPath(home) })
  })

  test('uses one on PATH only at the pinned version', async () => {
    const bin = join(home, 'bin')
    await mkdir(bin)
    const exe = join(bin, process.platform === 'win32' ? 'cua-driver.exe' : 'cua-driver')
    await writeFile(exe, '', { mode: 0o755 })
    const same = await locateDriver({ home, PATH: bin, versionOf: async () => `cua-driver ${CUA_DRIVER_VERSION}` })
    expect(same.state).toBe('path')
    expect(same.path?.toLowerCase()).toBe(exe.toLowerCase())
    const other = await locateDriver({ home, PATH: bin, versionOf: async () => 'cua-driver 0.70.0' })
    expect(other).toEqual({ state: 'path-other-version', version: '0.70.0', path: null })
  })

  test('is missing with nothing installed', async () => {
    expect(await locateDriver({ home, PATH: '', versionOf: async () => null })).toEqual({ state: 'missing', version: null, path: null })
  })
})

describe('installDriver', () => {
  const zip = new TextEncoder().encode('pretend zip')
  const asset = { name: 'cua.zip', sha256: sha256(zip), folder: 'cua-folder' }
  const unzip = async (_zip: string, into: string) => {
    await mkdir(join(into, 'cua-folder'), { recursive: true })
    await writeFile(join(into, 'cua-folder', 'cua-driver.exe'), 'exe')
  }

  test('puts a download whose hash matches into the version folder and leaves nothing else', async () => {
    const path = await installDriver({ home, asset, download: async () => new Response(zip), unzip })
    expect(path).toBe(installedDriverPath(home))
    expect(existsSync(path)).toBe(true)
    expect(await readdir(join(home, 'tools', 'cua-driver'))).toEqual([CUA_DRIVER_VERSION])
  })

  test('refuses a download whose hash does not match', async () => {
    const bad = installDriver({ home, asset, download: async () => new Response('tampered'), unzip })
    expect(bad).rejects.toThrow(/does not match the pinned SHA-256/)
    await bad.catch(() => undefined)
    expect(existsSync(installedDriverPath(home))).toBe(false)
    expect(await readdir(join(home, 'tools', 'cua-driver'))).toEqual([])
  })

  test('reports a failed download', async () => {
    expect(installDriver({ home, asset, download: async () => new Response('no', { status: 404 }), unzip })).rejects.toThrow(/HTTP 404/)
  })
})

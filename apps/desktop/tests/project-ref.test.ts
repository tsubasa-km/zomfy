import { expect, test } from 'bun:test'
import type { CatalogProject } from '@zomfy/protocol'
import { listedProject, sameProject } from '../src/features/projects'

const local = { hostId: 'local', projectId: 'p1' }
const wsl = { hostId: 'wsl:Ubuntu', projectId: 'q7' }
const other = { hostId: 'local', projectId: 'p2' }

test('two locations of one catalog project are the same project', () => {
  const catalog: CatalogProject[] = [{ id: 'local:p1', locations: [local, wsl] }]
  expect(sameProject(local, wsl, catalog)).toBe(true)
  expect(sameProject({ ...wsl }, local, catalog)).toBe(true)
  expect(sameProject(local, other, catalog)).toBe(false)
})

test('a location the catalog has not heard of is a project of its own', () => {
  expect(sameProject(local, { ...local }, [])).toBe(true)
  expect(sameProject(local, wsl, [])).toBe(false)
})

test('No project is only the same as No project', () => {
  expect(sameProject(null, null, [])).toBe(true)
  expect(sameProject(null, local, [])).toBe(false)
  expect(sameProject(local, null, [])).toBe(false)
})

test('a ref names the host project its host lists, and nothing for No project or one not listed', () => {
  const projects = [{ hostId: 'local', id: 'p1', name: 'one' }, { hostId: 'wsl:Ubuntu', id: 'p1', name: 'other host' }]
  expect(listedProject(local, projects)?.name).toBe('one')
  expect(listedProject({ hostId: 'wsl:Ubuntu', projectId: 'p1' }, projects)?.name).toBe('other host')
  expect(listedProject(other, projects)).toBeUndefined()
  expect(listedProject(null, projects)).toBeUndefined()
})

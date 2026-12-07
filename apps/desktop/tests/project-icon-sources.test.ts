import { expect, test } from 'bun:test'
import type { Project, ProjectLocation } from '@zomfy/protocol'
import { iconSources, locationOfSource } from '../src/features/project-icons/model/icon-sources'

// Which hosts give a project its icon (docs/specs/project-icons.md).

const here: ProjectLocation = { hostId: 'local', projectId: 'p1' }
const wsl: ProjectLocation = { hostId: 'wsl:Ubuntu', projectId: 'p9' }
const project = (id: string, icon?: Project['icon']): Project => ({ id, name: id, path: `/src/${id}`, kind: 'git', ...(icon ? { icon } : {}) })
const hosts = (a?: Project, b?: Project) => (l: ProjectLocation) => (l.hostId === 'local' ? a : b)
const asked = (sources: string[]) => sources.map(locationOfSource)

test('every host that has it is asked, in order; one that is away is not', () => {
  expect(asked(iconSources([here, wsl], hosts(project('p1'), project('p9'))))).toEqual([here, wsl])
  expect(asked(iconSources([here, wsl], hosts(undefined, project('p9'))))).toEqual([wsl])
})

test("the person's choice decides alone, on whichever host; the initials ask nobody", () => {
  expect(asked(iconSources([here, wsl], hosts(project('p1'), project('p9', { kind: 'file', path: 'a.png' }))))).toEqual([wsl])
  expect(iconSources([here, wsl], hosts(project('p1'), project('p9', { kind: 'initials' })))).toEqual([])
})

test('another choice or folder is another source, so it is asked again', () => {
  const [plain] = iconSources([here], hosts(project('p1')))
  const [chosen] = iconSources([here], hosts(project('p1', { kind: 'file', path: 'a.png' })))
  const [moved] = iconSources([here], hosts({ ...project('p1'), path: '/elsewhere' }))
  expect(new Set([plain, chosen, moved]).size).toBe(3)
})

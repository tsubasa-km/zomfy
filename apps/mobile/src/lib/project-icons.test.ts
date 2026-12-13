import { describe, expect, test } from 'bun:test'
import { ProjectIconCache, projectColorIndex, projectInitials } from './project-icons'

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('project marks', () => {
  test('initials and colour, as the desktop draws them', () => {
    expect(projectInitials('billing-api')).toBe('BA')
    expect(projectInitials('storefront')).toBe('ST')
    expect(projectInitials('')).toBe('')
    expect(projectColorIndex('zomfy', 8)).toBe(projectColorIndex('zomfy', 8))
    expect(projectColorIndex('zomfy', 8)).toBeLessThan(8)
  })

  test('fetches an icon once per host, project and choice, and tries a failure again', async () => {
    const calls: string[] = []
    let fail = true
    const cache = new ProjectIconCache(async (hostId, projectId) => {
      calls.push(`${hostId}/${projectId}`)
      if (fail) throw new Error('offline')
      return projectId === 'p1' ? 'data:image/png;base64,AA' : null
    })
    const p1 = { id: 'p1' }
    cache.want('h', p1)
    await tick()
    expect(cache.icons.get().size).toBe(0)

    fail = false
    cache.want('h', p1)
    cache.want('h', p1)
    await tick()
    expect(cache.icons.get().get(ProjectIconCache.key('h', p1))).toBe('data:image/png;base64,AA')
    cache.want('h', p1)
    cache.want('h', { id: 'p2' })
    await tick()
    expect(cache.icons.get().get(ProjectIconCache.key('h', { id: 'p2' }))).toBeNull()
    expect(calls).toEqual(['h/p1', 'h/p1', 'h/p2'])

    // A new choice on the desktop is fetched again.
    cache.want('h', { id: 'p1', icon: { kind: 'initials' } })
    await tick()
    expect(calls).toHaveLength(4)
  })
})

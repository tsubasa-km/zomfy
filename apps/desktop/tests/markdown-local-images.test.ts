import { describe, expect, test } from 'bun:test'
import { imagePathsIn, localImagePath } from '@/lib/chat-image-paths'

describe('a Markdown image of a local file', () => {
  test('names the file, whether written as a path or a file URL', () => {
    expect(localImagePath('C:/Users/me/out/flow.png')).toBe('C:/Users/me/out/flow.png')
    expect(localImagePath('file:///C:/Users/me/out/flow.png')).toBe('C:/Users/me/out/flow.png')
    expect(localImagePath('file:///home/me/out/flow.png')).toBe('/home/me/out/flow.png')
    expect(localImagePath('<C:/Users/me/my%20shots/flow.png>')).toBe('C:/Users/me/my shots/flow.png')
    expect(localImagePath('out/flow.png')).toBe('out/flow.png')
  })

  test('a web address or a file that is not an image is not one', () => {
    expect(localImagePath('https://example.com/flow.png')).toBeNull()
    expect(localImagePath('C:/Users/me/notes.md')).toBeNull()
  })

  test('shows under the message like a path in backticks, each once', () => {
    const message = '![now](C:/v/1-now.png)\n\nsee `C:/v/2-target.png` and ![again](C:/v/1-now.png) ![web](https://x.dev/a.png)\n\n```\n![code](C:/v/3.png)\n```'
    expect(imagePathsIn(message)).toEqual(['C:/v/1-now.png', 'C:/v/2-target.png'])
  })
})

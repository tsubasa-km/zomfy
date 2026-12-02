import { describe, expect, test } from 'bun:test'
import { EditorSelection, EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { markdownEnter } from '../src/components/markdown-editor/markdown-editing-commands'

function enter(doc: string, at = doc.length): string {
  let state = EditorState.create({ doc, selection: EditorSelection.cursor(at), extensions: [markdown({ base: markdownLanguage, addKeymap: false })] })
  markdownEnter({ state, dispatch: (tr) => (state = tr.state) })
  return state.doc.toString()
}

describe('Enter in a markdown list', () => {
  test.each([
    ['- [ ] item', '- [ ] item\n- [ ] '],
    ['- [x] done', '- [x] done\n- [ ] '],
    ['- [ ] one\n- [ ] two', '- [ ] one\n- [ ] two\n- [ ] '],
    ['memo\n\n- [ ] item', 'memo\n\n- [ ] item\n- [ ] '],
    ['- item', '- item\n- '],
    ['1. item', '1. item\n2. '],
    ['- [ ] a\n  - [ ] b', '- [ ] a\n  - [ ] b\n  - [ ] '],
    // A loose list (its first two items apart) continues on the very next line too, never a blank one.
    ['- [ ] a\n\n- [ ] b', '- [ ] a\n\n- [ ] b\n- [ ] '],
    ['- [ ] a\n\n- [ ] b\n- [ ] c', '- [ ] a\n\n- [ ] b\n- [ ] c\n- [ ] '],
    ['- a\n\n- b', '- a\n\n- b\n- '],
    ['1. a\n\n2. b', '1. a\n\n2. b\n3. '],
    ['> - [ ] a\n>\n> - [ ] b', '> - [ ] a\n>\n> - [ ] b\n> - [ ] ']
  ])('continues %j', (doc, expected) => {
    expect(enter(doc)).toBe(expected)
  })

  test.each([
    ['- [ ] item\n- [ ] ', '- [ ] item\n'],
    ['- [ ] ', ''],
    ['- item\n- ', '- item\n'],
    ['- [ ] a\n\n- [ ] b\n- [ ] ', '- [ ] a\n\n- [ ] b\n']
  ])('ends the list on an empty item %j', (doc, expected) => {
    expect(enter(doc)).toBe(expected)
  })

  test('splits an item at the caret', () => {
    expect(enter('- [ ] ab', 7)).toBe('- [ ] a\n- [ ] b')
  })
})

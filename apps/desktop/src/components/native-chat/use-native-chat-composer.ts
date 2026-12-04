import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { ChatCommand, ChatMcpServer } from '@zomfy/protocol'
import type { MarkdownEditorHandle } from '@/components/markdown-editor/MarkdownEditor'
import { appendToDraft, loadMentionFiles } from '@/chat-actions'
import { imageTypeOf, readDroppedImage } from '@/lib/chat-file-drop'
import { hostDropPath } from '@/lib/terminal-file-drop'
import { registerComposerDropTarget } from '@/lib/native-file-drop'
import { sendChordOf } from '@/lib/chat-send-chord'
import type { ChatImage } from '@/features/threads'
import type { HostId } from '@/features/projects'
import { patchChatSession, useChatSession, useChatStore } from '@/stores/chat-store'
import { useSetting } from '@/stores/settings-store'
import { mentionTextOf } from './mention-insert'
import { useZomfyMentions } from './use-zomfy-mentions'
import { mcpMentionText, skillMentionText } from '@/lib/chat-mentions'
import { useComposerConnectors } from '@/stores/composer-connectors-store'
import type { ComposerAutocomplete } from './NativeChatAutocompleteMenus'
import {
  commandKindOf,
  composerAutocompleteQuery,
  matchAbilityMentions,
  matchCommands,
  matchPathMentions,
  matchZomfyMentions,
  offeredConnectors
} from './composer-menu-items'
import { recallStep, type RecalledPrompt } from './native-chat-prompt-recall'

// What every composer does with its text box, whether a chat is behind it or (the "New thread" tab)
// none yet: the draft and its images, the `/` and `@` menus, the keys, pasted and dropped files.
// NativeChatComposerBox draws it; the caller says what sending does.

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

function readImage(file: File): Promise<ChatImage | null> {
  if (!IMAGE_TYPES.has(file.type)) return Promise.resolve(null)
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = typeof reader.result === 'string' ? reader.result : ''
      const comma = url.indexOf(',')
      resolve(comma === -1 ? null : { mimeType: file.type, data: url.slice(comma + 1) })
    }
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

export interface ComposerSource {
  /** The chat-store entry holding the draft: a session's id, or the "New chat" tab's own. */
  draftId: string
  /** The host the message goes to: dropped files' paths are written in its form. */
  hostId: HostId
  editorRef: React.RefObject<MarkdownEditorHandle | null>
  /** The `/` menu's commands; null leaves the menu out. */
  commands: { items: ChatCommand[]; status: 'loading' | 'ready' | 'error' } | null
  /** The workspace whose files the `@` menu lists; null leaves the menu out. */
  filesWorkspaceId: string | null
  /** The chat's folder below that workspace's root, when it runs in a subfolder: picked files are written from there. */
  filesFolder?: string | null
  /** The chat whose connected MCP servers the `@` menu lists too; null lists none. */
  connectorsSessionId?: string | null
  /** Where the chat's workflows live: the `@` menu lists their workflows and runs; null lists none. */
  workflowHome?: { hostId: HostId; projectId: string | null } | null
  /** A guess at the next prompt, offered while the composer is empty; Tab takes it. */
  suggestion: string | null
  /** The prompts sent here so far, oldest first, read when ArrowUp asks for one. */
  history: () => readonly string[]
  /** `newThread`: sent with Shift, so New thread opens after (docs/specs/send-and-new-thread.md). */
  onSubmit: (newThread: boolean) => void
}

export type NativeChatComposerState = ReturnType<typeof useNativeChatComposer>

export function useNativeChatComposer({
  draftId,
  hostId,
  editorRef,
  commands,
  filesWorkspaceId,
  filesFolder = null,
  connectorsSessionId = null,
  workflowHome = null,
  suggestion: offered,
  history,
  onSubmit
}: ComposerSource) {
  const { draft, draftImages } = useChatSession(draftId)
  const files = useChatStore((s) => (filesWorkspaceId ? s.mentionFiles[filesWorkspaceId] : undefined))
  const listboxId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [caret, setCaret] = useState(0)
  const [activeIndex, setActiveIndex] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<string | null>(null)
  const sendKey = useSetting('chatSendKey')
  const recalled = useRef<RecalledPrompt | null>(null)

  const found = composerAutocompleteQuery(draft, caret)
  const query = found && (found.mode === 'slash' ? commands !== null : filesWorkspaceId !== null) ? found : null
  useEffect(() => {
    if (query?.mode === 'file' && !files && filesWorkspaceId) void loadMentionFiles(filesWorkspaceId)
  }, [query?.mode, files, filesWorkspaceId])
  const connectors = useComposerConnectors(connectorsSessionId, hostId, query?.mode === 'ability')
  const servers = useMemo(() => offeredConnectors(connectors.servers), [connectors.servers])
  const zomfy = useZomfyMentions({ active: query?.mode === 'zomfy', sessionId: draftId, hostId, workspaceId: filesWorkspaceId, workflowHome })
  const skillItems = useMemo(() => commands?.items.filter((c) => commandKindOf(c) === 'skill') ?? [], [commands?.items])

  const autocomplete = useMemo((): ComposerAutocomplete | null => {
    if (!query || dismissedAt === draft) return null
    if (query.mode === 'slash') {
      return { ...query, mode: 'slash', items: matchCommands(commands?.items ?? [], query.query), status: commands?.status ?? 'loading' }
    }
    if (query.mode === 'file') {
      return { ...query, mode: 'file', items: matchPathMentions(files?.value ?? [], query.query), status: files?.status ?? 'loading' }
    }
    const items = query.mode === 'ability' ? matchAbilityMentions(skillItems, servers, query.query) : matchZomfyMentions(zomfy, query.query)
    // `$` and `#` step aside when nothing matches, so `$HOME`, `#123` or a heading are typed through.
    if (items.length === 0 && query.query) return null
    return { ...query, mode: query.mode, items, status: query.mode === 'ability' ? connectors.status : 'ready' }
  }, [query?.mode, query?.query, query?.start, query?.end, commands?.items, commands?.status, files, servers, connectors.status, skillItems, zomfy, dismissedAt, draft])
  const skills = skillItems
  // The names a leading `/command` is drawn in color for, once it names one of them.
  const commandNames = useMemo(() => commands?.items.map((c) => c.name) ?? [], [commands?.items])
  const optionCount = autocomplete?.items.length ?? 0
  const selected = Math.min(activeIndex, Math.max(0, optionCount - 1))
  // Tab takes the guess, as in the Claude apps.
  const suggestion = draft === '' && draftImages.length === 0 ? offered : null

  function setDraft(value: string) {
    patchChatSession(draftId, { draft: value })
  }

  function clear() {
    patchChatSession(draftId, { draft: '', draftImages: [] })
    setCaret(0)
  }

  function choose(index: number) {
    if (!autocomplete) return
    let insert: string
    if (autocomplete.mode === 'slash') insert = `/${autocomplete.items[index]?.name ?? autocomplete.query} `
    else {
      const item = autocomplete.items[index]
      const sigil = autocomplete.mode === 'file' ? '@' : autocomplete.mode === 'ability' ? '$' : '#'
      insert = item ? mentionTextOf(item, filesFolder) : `${sigil}${autocomplete.query} `
    }
    setActiveIndex(0)
    editorRef.current?.replaceRange(autocomplete.start, autocomplete.end, insert)
  }

  /** Text at the caret, after a space when the word before it has none. */
  function insertAtCaret(text: string) {
    const before = draft.slice(0, caret)
    editorRef.current?.replaceRange(caret, caret, before === '' || /\s$/.test(before) ? text : ` ${text}`)
  }

  /** A skill's chip at the caret (the + menu's $Skill); the daemon puts it in the agent's form. */
  function insertSkill(name: string) {
    insertAtCaret(skillMentionText(name))
  }

  /** An MCP server's chip at the caret (the + menu's $Connector). */
  function insertConnector(server: ChatMcpServer) {
    insertAtCaret(mcpMentionText(server.name))
  }

  /** An arrow key walking the prompts sent here (native-chat-prompt-recall.ts); a composer holding an image is not empty. */
  function recall(e: KeyboardEvent): boolean {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || draftImages.length > 0) return false
    const step = recallStep(e.key, draft, caret, recalled.current, history())
    if (step === null) return false
    if (step !== 'hold') {
      recalled.current = step.recalled
      editorRef.current?.replaceRange(0, draft.length, step.text)
    }
    return true
  }

  function handleKeyDown(e: KeyboardEvent): boolean {
    if (suggestion && e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      editorRef.current?.replaceRange(0, 0, suggestion)
      return true
    }
    if (autocomplete && optionCount > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const step = e.key === 'ArrowDown' ? 1 : -1
        setActiveIndex((selected + step + optionCount) % optionCount)
        return true
      }
      const plainEnter = e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey
      if (e.key === 'Tab' || plainEnter) {
        // With Enter sending, a fully typed command sends on Enter; Tab always completes.
        const exact = autocomplete.mode === 'slash' && autocomplete.items[selected]?.name === autocomplete.query
        if (e.key === 'Tab' || !exact || sendKey !== 'enter') {
          choose(selected)
          return true
        }
      }
    }
    if (autocomplete && e.key === 'Escape') {
      setDismissedAt(draft)
      return true
    }
    if (recall(e)) return true
    // The chosen Enter sends; Cmd/Ctrl+Enter always does; with Shift too, New thread opens after.
    const chord = sendChordOf(e, sendKey)
    if (chord) {
      onSubmit(chord === 'send-new-thread')
      return true
    }
    return false
  }

  /** Opens the @ file menu at the caret, as typing @ would. */
  function startFileMention() {
    const before = draft.slice(0, caret)
    editorRef.current?.replaceRange(caret, caret, before === '' || /\s$/.test(before) ? '@' : ' @')
  }

  async function addImages(list: Iterable<File>) {
    const images = (await Promise.all([...list].map(readImage))).filter((i): i is ChatImage => i !== null)
    if (images.length > 0) patchChatSession(draftId, (c) => ({ draftImages: [...c.draftImages, ...images] }))
  }

  function removeImage(index: number) {
    patchChatSession(draftId, (c) => ({ draftImages: c.draftImages.filter((_, i) => i !== index) }))
  }

  /** Pasted files: images attach (true: the editor then inserts nothing). */
  function pasteFiles(pasted: File[]): boolean {
    const images = pasted.filter((f) => IMAGE_TYPES.has(f.type))
    if (images.length === 0) return false
    void addImages(images)
    return true
  }

  // Files dropped from the OS come as paths (the page never sees the drop): images attach, other
  // files go in as their paths, in the form the chat's host uses.
  const dropRef = useRef<(paths: string[]) => void>(() => {})
  dropRef.current = (paths) => {
    const images = paths.filter((p) => imageTypeOf(p) !== null)
    const others = paths.filter((p) => imageTypeOf(p) === null)
    if (others.length > 0) appendToDraft(draftId, others.map((p) => hostDropPath(p, hostId)).join(' '))
    for (const path of images) {
      readDroppedImage(path).then(
        (image) => patchChatSession(draftId, (c) => ({ draftImages: [...c.draftImages, image] })),
        (error: unknown) => toast.error(error instanceof Error ? error.message : String(error))
      )
    }
    editorRef.current?.focusEnd()
  }
  useEffect(() => registerComposerDropTarget(draftId, (paths) => dropRef.current(paths)), [draftId])

  return {
    draftId,
    draft,
    draftImages,
    caret,
    setCaret,
    sendKey,
    suggestion,
    autocomplete,
    selected,
    optionCount,
    listboxId,
    fileInput,
    setDraft,
    clear,
    choose,
    handleKeyDown,
    resetActiveIndex: () => setActiveIndex(0),
    startFileMention,
    skills,
    insertSkill,
    insertConnector,
    pickImages: () => fileInput.current?.click(),
    addImages,
    removeImage,
    pasteFiles,
    commandNames
  }
}

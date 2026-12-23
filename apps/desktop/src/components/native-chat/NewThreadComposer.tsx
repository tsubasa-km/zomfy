import { useEffect, useRef } from 'react'
import { agentPermissionModes, chatAgentLabel, isChatAgentId, type ChatAgentId, type ChatModel, type ProjectThreadDefaults } from '@zomfy/protocol'
import { AlertCircle, Zap } from 'lucide-react'
import { appendToDraft, loadCatalog, onComposerFocusRequest } from '@/chat-actions'
import { useChatAgents } from '@/lib/chat-agents'
import type { MarkdownEditorHandle } from '@/components/markdown-editor/MarkdownEditor'
import { allFolders, useStore } from '@/session-store'
import type { ChatImage } from '@/features/threads'
import type { HostAddress } from '@/daemon/hosts'
import { useChatStore } from '@/stores/chat-store'
import { newThreadDraftId, setNewThreadAgentModel, setNewThreadCodexFast, setNewThreadOptions, startingAgent, useNewThreadStart, type NewThreadStart } from '@/stores/new-thread-store'
import { setStartTab, useStartTab } from '@/stores/start-tab-store'
import { DEFAULT_MODEL } from './session-option-labels'
import { ThreadDefaultsFields } from '@/features/project-thread-defaults'
import { Button } from '@/components/ui/button'
import { NativeChatAgentPicker } from './NativeChatAgentPicker'
import { NativeChatAttachMenu } from './NativeChatAttachMenu'
import { NativeChatComposerAction, NativeChatComposerBox, SEND_LABEL, SEND_NEW_THREAD_LABEL } from './NativeChatComposerBox'
import { NativeChatDictationButton } from './NativeChatDictationButton'
import { NativeChatPermissionModePicker } from './NativeChatPermissionModePicker'
import { NativeChatSessionOptionChoices, sessionOptionLabels } from './NativeChatSessionOptionPicker'
import { useNativeChatComposer } from './use-native-chat-composer'
import { useProjectThreadStart } from './use-project-thread-start'
import { askMaster, isMasterMention } from './ask-master'
import { t } from '@/i18n/i18n'

// The "New thread" tab's composer: the same box and input as an open chat's (NativeChatComposer),
// before a session exists. It offers what can be known by then: the agent, and for Claude the
// permission mode, model and effort, which the thread's first turn runs with. An ACP agent's own
// modes and models come from its session, so they show once the thread is open — except Command
// Code, Codex, OpenCode and Antigravity, whose host model lists Settings already probed, so
// their drafts offer models like Claude's does.
// For Codex the Fast chip chooses the starting tier (docs/specs/codex-fast-mode.md); with project
// defaults, their Fast mode field does instead. The model, effort, mode and Fast picked here are
// remembered for the next new thread (stores/new-thread-store.ts); the agent lasts for this tab only.

const NO_PROMPTS: readonly string[] = []

export function NewThreadComposer({
  tabId,
  hostId,
  folderId: folderId,
  projectId,
  threadDefaults,
  busy,
  onStart
}: {
  /** The New thread tab it is in, whose draft it keeps. */
  tabId: string
  /** The host the thread starts on. */
  hostId: HostAddress
  /**
   * The folder whose files the `@` menu lists and whose commands the `/` menu lists: the one the
   * thread starts in, or the main checkout of the project it gets a worktree of. Null for a thread
   * that starts in a fresh folder, which has neither yet.
   */
  folderId: string | null
  projectId: string | null
  threadDefaults?: ProjectThreadDefaults
  /** The thread is being created. */
  busy: boolean
  /** `again`: started with Shift, so New thread stays for the next one (docs/specs/send-and-new-thread.md). */
  onStart: (text: string, images: ChatImage[], start: NewThreadStart, again: boolean) => Promise<boolean>
}) {
  const editorRef = useRef<MarkdownEditorHandle>(null)
  const remembered = useNewThreadStart()
  const { agents, kind } = useChatAgents(hostId)
  // The agent picked for this tab (here, or by the agent's own "+" entry), else the Settings default; a
  // pick lasts for this tab only and may not run on the host it starts on now.
  const tabAgent = useStartTab(tabId)?.agent
  const wanted = isChatAgentId(tabAgent) ? tabAgent : remembered.agent
  const agent = startingAgent(wanted, (id) => kind !== 'ready' || agents.find((a) => a.id === id)?.status === 'ready')
  const pickAgent = (picked: ChatAgentId) => setStartTab(tabId, { agent: picked })
  const projectStart = useProjectThreadStart(hostId, projectId, threadDefaults, agent, remembered.options.permissionMode)
  const claude = agent === 'claude'
  // Codex offers every mode before its thread starts; other agents show theirs once it has (codex-and-acp-parity.md).
  const permissionModes = claude ? null : agentPermissionModes(agent, [])

  // Models are the account's, not the folder's: any folder on the host can say which there are.
  const catalogFolderId = useStore((s) => folderId ?? allFolders(s).find((w) => w.hostId === hostId)?.id ?? null)
  const catalog = useChatStore((s) => (catalogFolderId ? s.catalogs[catalogFolderId] : undefined))
  const fallbackModels = useChatStore(
    (s) =>
      Object.values(s.catalogs)
        .map((c) => c.value?.models)
        .find((m) => m && m.length > 0) ?? null
  )
  useEffect(() => {
    if (claude && catalogFolderId) void loadCatalog(catalogFolderId)
  }, [claude, catalogFolderId])
  const models = catalog?.value?.models?.length ? catalog.value.models : (fallbackModels ?? [])
  const model = models.find((m) => m.value === (remembered.options.model ?? 'default'))
  // An effort the picked model does not have is not sent: the thread starts as the menu reads.
  const effort = remembered.options.effort && (model ? model.efforts.includes(remembered.options.effort) : models.length === 0) ? remembered.options.effort : null
  const options = { ...remembered.options, effort }
  const labels = sessionOptionLabels(options, models)

  // Command Code, Codex and OpenCode models are known before a session exists (Settings probed
  // them from the host), so their drafts pick models like Claude's does. The Default entry means
  // the model a thread would start on anyway: the Settings default, else the agent's own.
  const draftModelsEnabled = agent === 'command-code' || agent === 'codex' || agent === 'opencode' || agent === 'antigravity'
  const draftInfo = draftModelsEnabled ? agents.find((a) => a.id === agent) : undefined
  const draftDefaultId = draftInfo?.defaultModel ?? draftInfo?.catalogDefaultModel ?? null
  const draftModels: ChatModel[] = draftInfo?.models?.length
    ? [
        { value: DEFAULT_MODEL, displayName: t('Default'), description: draftDefaultId ?? '', efforts: [] },
        ...draftInfo.models.map((m) => ({ value: m.id, displayName: m.name, description: m.description ?? '', efforts: [] }))
      ]
    : []
  const rememberedDraftModel = remembered.agentModels[agent]
  const pickedDraftModel =
    rememberedDraftModel && draftInfo?.models?.some((m) => m.id === rememberedDraftModel) ? rememberedDraftModel : null
  const draftChoices = { ...options, model: pickedDraftModel, effort: null }
  const draftLabels = sessionOptionLabels(draftChoices, draftModels)

  const composer = useNativeChatComposer({
    draftId: newThreadDraftId(tabId),
    hostId,
    editorRef,
    // Claude's commands are its folder's; another agent's arrive with its session.
    commands: claude && folderId ? { items: catalog?.value?.commands ?? [], status: catalog?.status ?? 'loading' } : null,
    filesFolderId: folderId,
    suggestion: null,
    history: () => NO_PROMPTS,
    onSubmit: submit
  })
  const { draft, draftImages, sendKey } = composer
  const canSend = draft.trim().length > 0 || draftImages.length > 0
  const canStart = !projectStart.issue && !projectStart.checking

  async function submit(again = false) {
    if (busy || !canSend) return
    // `@master …` at the start asks the Master in a new Master chat, as an open chat's composer does.
    if (askMaster(draft, { clear: () => composer.clear(), restore: (asked) => appendToDraft(newThreadDraftId(tabId), asked) })) return
    if (!canStart) return
    const started = await onStart(
      draft.trim(),
      draftImages,
      {
        agent,
        options,
        agentModels: remembered.agentModels,
        threadOptions:
          projectStart.options ??
          (agent === 'codex' && remembered.codexFast
            ? { model: pickedDraftModel, effort: null, fastMode: 'on' }
            : draftModels.length && pickedDraftModel
              ? { model: pickedDraftModel, effort: null }
              : undefined)
      },
      again
    )
    if (started) projectStart.reset()
  }

  // The tab opens ready to type, and is again once a thread has started from it.
  useEffect(() => {
    if (!busy) editorRef.current?.focus()
  }, [busy])
  // And when asked to be: a project was just made for this tab, which may have been open already.
  useEffect(() => onComposerFocusRequest(tabId, () => editorRef.current?.focus()), [tabId])

  return (
    <NativeChatComposerBox
      composer={composer}
      editorRef={editorRef}
      placeholder={t('Ask anything, or describe a task')}
      notice={projectStart.issue ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 px-1 text-xs text-destructive" role="status">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden />{projectStart.issue}
          {projectStart.options && (projectStart.options.model || projectStart.options.effort || projectStart.options.fastMode) ? (
            <Button type="button" size="xs" variant="outline" onClick={projectStart.useAgentDefaults}>{t('Use agent defaults')}</Button>
          ) : null}
        </div>
      ) : null}
      left={
        <NativeChatAttachMenu
          session={null}
          onPickImages={composer.pickImages}
          onMentionFile={folderId ? composer.startFileMention : undefined}
          skills={composer.skills}
          onPickSkill={composer.insertSkill}
        />
      }
      right={
        <>
          <NativeChatAgentPicker
            hostId={hostId}
            current={agent}
            model={projectStart.options ? projectStart.modelLabel : claude ? labels.model : draftModels.length ? draftLabels.model : null}
            detail={projectStart.options ? (projectStart.fastOn ? `${projectStart.effortLabel} · ${t('Fast')}` : projectStart.effortLabel) : claude ? labels.effort : null}
            spoken={projectStart.options ? `${t('Model {model}, Effort {effort}', { model: projectStart.modelLabel, effort: projectStart.effortLabel })}${projectStart.fastOn ? `, ${t('Fast mode on')}` : ''}` : claude ? labels.spoken : draftModels.length ? draftLabels.spoken : undefined}
            onSelect={pickAgent}
          >
            {(close) =>
              projectStart.options ? (
                <div className="min-w-0 flex-1 space-y-2 p-2.5">
                  <ThreadDefaultsFields catalog={projectStart.catalog} options={projectStart.options} onChange={projectStart.set} />
                  {projectStart.own && (
                    <Button type="button" size="xs" variant="ghost" onClick={() => { projectStart.reset(); close() }}>
                      {t('Reset to project defaults')}
                    </Button>
                  )}
                </div>
              ) : draftModels.length ? (
                <NativeChatSessionOptionChoices
                  options={draftChoices}
                  models={draftModels}
                  loading={false}
                  onChange={(patch) => setNewThreadAgentModel(agent, patch.model ?? null)}
                  onDone={close}
                />
              ) : !claude ? (
                <p className="px-3 py-2.5 text-xs leading-snug text-muted-foreground" data-new-thread-agent-note>
                  {t("{agent}'s own models and modes can be picked once the thread has started.", { agent: chatAgentLabel(agent) })}
                </p>
              ) : models.length === 0 && catalog?.status !== 'loading' ? (
                <p className="px-3 py-2.5 text-xs leading-snug text-muted-foreground" data-new-thread-agent-note>
                  {t("The thread starts with Claude's default model. Its models can be picked once the thread has started.")}
                </p>
              ) : (
                <NativeChatSessionOptionChoices
                  options={options}
                  models={models}
                  loading={catalog?.status === 'loading'}
                  onChange={setNewThreadOptions}
                  onDone={close}
                />
              )
            }
          </NativeChatAgentPicker>
          {agent === 'codex' && !projectStart.options ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={remembered.codexFast === true}
              aria-label={t('Fast mode')}
              data-new-thread-fast
              onClick={() => setNewThreadCodexFast(!(remembered.codexFast ?? false))}
              className={remembered.codexFast ? 'bg-accent text-accent-foreground hover:bg-accent' : undefined}
            >
              <Zap className="size-3.5" aria-hidden />{t('Fast')}
            </Button>
          ) : null}
          {claude ? (
            <NativeChatPermissionModePicker
              current={options.permissionMode}
              // With no model list at all, Auto stays offered; Claude refuses it if the model cannot.
              autoAvailable={projectStart.options ? !projectStart.autoUnavailable : model ? model.supportsAutoMode === true : models.length === 0}
              onSelect={(permissionMode) => setNewThreadOptions({ permissionMode })}
            />
          ) : permissionModes?.length ? (
            <NativeChatPermissionModePicker
              current={options.permissionMode}
              autoAvailable
              offered={permissionModes}
              agent={agent}
              onSelect={(permissionMode) => setNewThreadOptions({ permissionMode })}
            />
          ) : null}
          <NativeChatDictationButton
            onTranscript={(text) => {
              // Appends to the draft as it is when the transcript lands, not when recording began.
              const current = editorRef.current?.getValue() ?? draft
              composer.setDraft(current && !/\s$/.test(current) ? `${current} ${text}` : `${current}${text}`)
            }}
          />
        </>
      }
      actions={
        busy ? (
          <NativeChatComposerAction kind="busy" label={t('Starting the thread…')} onClick={() => {}} />
        ) : (
          <NativeChatComposerAction
            kind="send"
            label={t('Start thread ({key})', { key: SEND_LABEL[sendKey] })}
            disabled={!canSend || (!canStart && !isMasterMention(draft))}
            hint={projectStart.checking ? t('Checking the starting model, effort and Fast mode…') : undefined}
            newThread={{ label: t('Send and open a new thread'), hint: t('Send and open a new thread ({key})', { key: SEND_NEW_THREAD_LABEL }) }}
            onClick={submit}
          />
        )
      }
    />
  )
}

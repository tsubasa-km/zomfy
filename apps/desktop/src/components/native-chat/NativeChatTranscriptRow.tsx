import { memo } from 'react'
import { ChevronRight, CircleAlert, GitFork, SquareTerminal, Undo2 } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { NativeChatMarkdown } from './NativeChatMarkdown'
import { chatImageSrc, openChatLightbox } from './ChatLightbox'
import { NativeChatCopyButton } from './NativeChatCopyButton'
import { NativeChatDecisionLine, NativeChatToolGroup } from './NativeChatToolGroup'
import { NativeChatTaskList } from './NativeChatTaskList'
import { NativeChatTurnDiffRollup } from './NativeChatTurnDiffRollup'
import {
  NativeChatInterruptedContinueButton,
  NativeChatResumedDivider,
  NativeChatRetryButton,
  NativeChatSignInActions
} from './NativeChatTurnRecovery'
import { NATIVE_CHAT_QUOTE_SOURCE_PROPS } from './NativeChatSelectionQuote'
import { NativeChatWorkflowRunCard } from './NativeChatWorkflowRunCard'
import { NativeChatPromptOrigin } from './NativeChatPromptOrigin'
import { NativeChatNextStepsCard, type NextStepsActions } from './NativeChatNextStepsCard'
import { sameTranscriptRow, thinkingStartsOpen, type TranscriptRowModel } from './native-chat-transcript-model'
import { useNativeChatDisclosure } from './native-chat-disclosure-store'
import { useSetting } from '@/stores/settings-store'
import { t } from '@/i18n/i18n'

// Rows follow Orca's NativeChatUserMessageRow, NativeChatAssistantMessageRow,
// NativeChatReasoningRow, NativeChatToolRun and NativeChatNoticeRow.

/** Hover-revealed controls under a message, as Orca reveals copy and rewind together. */
const META_REVEAL =
  'transition-opacity can-hover:pointer-events-none can-hover:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 [.group:has(:focus-visible)_&]:pointer-events-auto [.group:has(:focus-visible)_&]:opacity-100'

export type TranscriptRowActions = {
  /** Absent while a turn runs: rewinding needs the agent stopped. */
  onRewind?: (messageId: string) => void
  onRevealFile: (path: string) => void
  /** A new chat with the conversation through this prompt's exchange. */
  onForkFrom?: (messageId: string) => void
  /** Why forking is off in this chat (another agent's); the button shows disabled with it. */
  forkUnavailable?: string
  /** Only on the row of a turn that ended short with nothing after it: Continue or Retry. */
  onRecover?: (kind: 'continue' | 'retry') => void
  /** Opens Claude Code's login on the chat's host, offered with Try again when a turn failed signed out. */
  onSignIn?: () => void
  /** The workspace folder, dropped from the paths rows show. */
  cwd: string
  /** Where this chat's workflow runs live: its host and (main) project. */
  workflows: { hostId: string; projectId: string | null; projectName: string }
  /** What a Next steps card's buttons do. */
  nextSteps: NextStepsActions
}

type TranscriptRowProps = { row: TranscriptRowModel; rowKey: string; actions: TranscriptRowActions }

/** A streamed chunk changes the last row; the rest of a long chat keeps what it rendered. */
export const NativeChatTranscriptRow = memo(
  TranscriptRow,
  (prev: TranscriptRowProps, next: TranscriptRowProps) =>
    prev.rowKey === next.rowKey && prev.actions === next.actions && sameTranscriptRow(prev.row, next.row)
)

function TranscriptRow({ row, rowKey, actions }: TranscriptRowProps) {
  switch (row.kind) {
    case 'user': {
      const { item } = row
      const messageId = item.messageId
      if (item.resumed) return <NativeChatResumedDivider kind={item.resumed} />
      if (item.origin) return <NativeChatPromptOrigin origin={item.origin} text={item.text} rowKey={rowKey} />
      return (
        <div
          className="group relative flex flex-col items-end gap-0.5"
          data-native-chat-user-row={rowKey}
          data-native-chat-message-text={item.text}
        >
          <div className="max-w-[80%] rounded-2xl bg-chat-user-surface px-4 py-2.5 text-sm text-chat-foreground-strong">
            {item.images?.length ? (
              <div className="mb-1.5 flex flex-wrap justify-end gap-2">
                {item.images.map((image, index) => (
                  <button
                    key={index}
                    type="button"
                    title={t('Show larger')}
                    className="cursor-zoom-in"
                    onClick={() => openChatLightbox(item.images!.map((i) => ({ src: chatImageSrc(i) })), index)}
                  >
                    <img
                      src={chatImageSrc(image)}
                      alt={t('Image {n}', { n: index + 1 })}
                      className="max-h-40 max-w-60 rounded-md border border-border object-contain"
                    />
                  </button>
                ))}
              </div>
            ) : null}
            {item.text ? <NativeChatMarkdown rowKey={rowKey} content={item.text} className="text-sm" mentions /> : null}
          </div>
          <div data-native-chat-find-skip className={cn('flex items-center gap-1 select-none', META_REVEAL)}>
            {item.text ? <NativeChatCopyButton text={item.text} /> : null}
            {messageId && actions.onRewind ? (
              <RewindButton onRewind={() => actions.onRewind?.(messageId)} />
            ) : null}
            {messageId && actions.onForkFrom ? (
              <MetaActionButton
                label={actions.forkUnavailable ?? t('Fork from here')}
                data-native-chat-fork-from
                disabled={actions.forkUnavailable !== undefined}
                onClick={() => actions.onForkFrom?.(messageId)}
              >
                <GitFork className="size-3.5" />
              </MetaActionButton>
            ) : null}
          </div>
        </div>
      )
    }
    case 'agent':
      return (
        <div
          className="group relative max-w-full text-sm leading-relaxed text-chat-foreground select-text"
          data-native-chat-message-text={row.text}
        >
          <div {...NATIVE_CHAT_QUOTE_SOURCE_PROPS}>
            <NativeChatMarkdown rowKey={rowKey} content={row.text} className="text-sm" mentions="agent" />
          </div>
          <div data-native-chat-find-skip className={cn('mt-1 -mb-5 flex w-fit items-center gap-1 select-none', META_REVEAL)}>
            <NativeChatCopyButton text={row.text} />
          </div>
        </div>
      )
    case 'thought':
      return <ReasoningRow markdown={row.text} prominent={row.prominent === true} rowKey={rowKey} />
    case 'tools':
      return <NativeChatToolGroup tools={row.tools} rowKey={rowKey} cwd={actions.cwd} />
    case 'tasks':
      return <NativeChatTaskList list={row.list} previous={row.previous} />
    case 'next-steps':
      return <NativeChatNextStepsCard row={row} rowKey={rowKey} actions={actions.nextSteps} />
    case 'turn-diff':
      return <NativeChatTurnDiffRollup diff={row.diff} onReveal={actions.onRevealFile} />
    case 'decision':
      return <NativeChatDecisionLine title={row.title} outcome={row.outcome} cwd={actions.cwd} />
    case 'compaction': {
      const label = row.status === 'completed' ? t('Context compacted') : row.status === 'in_progress' ? t('Compacting context…') : t('Compaction failed')
      return (
        <div role="separator" aria-label={label} className="flex items-center gap-3 py-2 text-xs text-chat-foreground-faint">
          <span className="h-px flex-1 bg-border" />
          <span>{label}</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      )
    }
    case 'background': {
      const failed = row.status === 'failed' || row.status === 'killed'
      const Icon = failed ? CircleAlert : SquareTerminal
      return (
        <div data-native-chat-background={row.status ?? ''} className="flex min-w-0 items-center gap-2 text-xs text-chat-foreground-faint">
          <Icon className={cn('size-3.5 shrink-0', failed && 'text-destructive')} />
          <span className="min-w-0 truncate select-text" title={row.summary}>
            {row.summary}
          </span>
        </div>
      )
    }
    case 'notice': {
      if (row.runId) return <NativeChatWorkflowRunCard runId={row.runId} {...actions.workflows} />
      const { onRecover, onSignIn } = actions
      // A usage limit's actions live in the banner above the composer.
      const recovery =
        onRecover && row.turnEnd?.reason === 'interrupted' ? (
          <NativeChatInterruptedContinueButton onContinue={() => onRecover('continue')} />
        ) : onRecover && row.turnEnd?.reason === 'error' && row.turnEnd.signIn === 'claude' && onSignIn ? (
          <NativeChatSignInActions onSignIn={onSignIn} onRetry={() => onRecover('retry')} />
        ) : onRecover && row.turnEnd?.reason === 'error' ? (
          <NativeChatRetryButton onRetry={() => onRecover('retry')} />
        ) : null
      return row.severity === 'error' ? (
        <div className="flex min-w-0 max-w-full flex-col items-start gap-1.5" data-native-chat-sign-in={row.turnEnd?.reason === 'error' && row.turnEnd.signIn ? '' : undefined}>
          {/* An icon as well as the colour, so the failure reads in greyscale and to colour-blind eyes too. */}
          <p className="flex min-w-0 max-w-full items-start gap-1.5 text-sm break-words whitespace-pre-line text-destructive select-text">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">{row.text}</span>
          </p>
          {recovery}
        </div>
      ) : (
        <div className="flex min-h-8 items-center gap-2 border-b border-border text-sm text-chat-foreground-faint tabular-nums">
          <span className="min-w-0 flex-1">{row.text}</span>
          {recovery}
        </div>
      )
    }
  }
}

function RewindButton({ onRewind }: { onRewind: () => void }) {
  return (
    <MetaActionButton label={t('Rewind to here')} data-native-chat-rewind onClick={onRewind}>
      <Undo2 className="size-3.5" />
    </MetaActionButton>
  )
}

/** An icon button under a message; disabled ones stay hoverable so their tooltip gives the reason. */
function MetaActionButton({
  label,
  disabled = false,
  onClick,
  children,
  ...data
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
} & Record<`data-${string}`, unknown>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-disabled={disabled || undefined}
          {...data}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-chat-foreground-faint transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent aria-disabled:hover:text-chat-foreground-faint"
          onClick={() => {
            if (!disabled) onClick()
          }}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

function ReasoningRow({ markdown, prominent, rowKey }: { markdown: string; prominent: boolean; rowKey: string }) {
  const display = useSetting('chatThinkingDisplay')
  // The start state follows the setting and the turn's end; a click holds until either changes.
  const { open, setOpen } = useNativeChatDisclosure(`${rowKey}:reasoning`, thinkingStartsOpen(display, prominent))
  if (!markdown.trim()) return null
  // Thinking that likely holds the answer reads whole; the rest keeps its own scroll box.
  const shown = prominent && display !== 'collapsed'
  return (
    <div className="min-w-0 text-sm text-chat-foreground-faint" data-native-chat-thought={shown ? 'prominent' : ''}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="group/reasoning flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
          >
            <span className="flex size-4 shrink-0 items-center justify-center">
              <BrainGlyph />
            </span>
            <span className="min-w-0 truncate text-sm leading-relaxed text-chat-foreground-faint transition-colors group-hover/reasoning:text-chat-foreground">
              {t('Thinking')}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-chat-foreground-faint transition-all group-hover/reasoning:opacity-100 group-data-[state=open]/reasoning:rotate-90 group-data-[state=open]/reasoning:opacity-100 motion-reduce:transition-none can-hover:opacity-0" />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div
            className={cn(
              'mt-1 ml-2 border-l-2 border-border pl-3.5 text-chat-foreground-faint',
              !shown && 'scrollbar-sleek max-h-80 overflow-y-auto'
            )}
          >
            <NativeChatMarkdown rowKey={`${rowKey}:reasoning`} content={markdown} className="text-sm" />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function BrainGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
      <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
    </svg>
  )
}

// The feedback overlay (docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md): pin
// elements and draw over the page, each with a comment, then send one bundle. Loaded only while the
// tool is on (model/overlay-loader.ts): in the dev server always, in the installed app when
// Settings › General › Developer tools is on.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowUpRight, ClipboardCheck, Clock, MessageSquarePlus, MousePointer2, MoveUpRight, Pencil, Square, Trash2, X } from 'lucide-react'
import { getElementContext } from 'react-grab/primitives'
import type { FeedbackBox, FeedbackPoint as Point } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'
import {
  addFeedbackMark,
  addFeedbackView,
  clearFeedbackMarks,
  getFeedbackState,
  removeFeedbackMark,
  setFeedbackComment,
  setFeedbackCrop,
  setFeedbackMode,
  toggleFeedbackMode,
  updateFeedbackView,
  useFeedbackMarks,
  useFeedbackMode,
  type DrawingMark,
  type ElementMark,
  type FeedbackViewShot,
} from '../model/feedback-store'
import { anchorOf } from '../model/geometry'
import { boxOf, componentName, DEV_BUILD, modulePaths } from '../model/pins'
import { isFeedbackShortcut } from '../model/shortcut'
import { cropImage, onScreen, sameView, viewPrint, type ViewPrint } from '../model/views'
import { CommentBox } from './CommentBox'
import { FeedbackActions, type SendState } from './FeedbackActions'
import { FeedbackToolButton } from './FeedbackToolButton'
import { CHROME, INK, Shape } from './marks'
import { captureViewport, copyText, elementAt, nextFrame, scrollUnder } from './page'
import { saveCurrentBundle, sendBundleSummary } from './send-bundle'

const SHORTCUT = navigator.userAgent.includes('Mac') ? 'Cmd+Shift+.' : 'Ctrl+Shift+.'

type Tool = 'select' | 'stroke' | 'arrow' | 'rect'
/** Where the last summary went: a chat's title with how, or the clipboard. */
type Delivered = { kind: 'sent' | 'queued'; title: string } | { kind: 'clipboard' }
type NewMark = Pick<ElementMark, 'kind' | 'element' | 'box' | 'context'> | Pick<DrawingMark, 'kind' | 'points'>

const findView = (print: ViewPrint): FeedbackViewShot | null => [...getFeedbackState().views].reverse().find((view) => sameView(view.print, print)) ?? null

export function FeedbackOverlay({ host }: { host: HTMLElement }) {
  const active = useFeedbackMode()
  const marks = useFeedbackMarks()
  const [tool, setTool] = useState<Tool>('select')
  const [open, setOpen] = useState<number | null>(null)
  const [hover, setHover] = useState<{ box: FeedbackBox; name: string | null } | null>(null)
  const [draft, setDraft] = useState<Point[] | null>(null)
  const [send, setSend] = useState<SendState>({ phase: 'idle' })
  const [delivered, setDelivered] = useState<Delivered | null>(null)
  const deliveredTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(deliveredTimer.current), [])
  const [, setLayout] = useState(0)
  /** The view on screen now, whose drawings are shown; null on a screen no mark was made on. */
  const [currentView, setCurrentView] = useState<number | null>(null)
  /** Shots are taken one at a time, in the order the marks were made. */
  const shots = useRef<Promise<void>>(Promise.resolve())

  const marksRef = useRef(marks)
  marksRef.current = marks
  // Pins follow their element while the layout moves.
  const elementMarks = marks.some((mark) => mark.kind === 'element')
  useEffect(() => {
    if (!active || !elementMarks) return
    let frame = 0
    let last = ''
    const loop = () => {
      let signature = ''
      for (const mark of marksRef.current) {
        if (mark.kind !== 'element' || !mark.element.isConnected) continue
        mark.box = boxOf(mark.element)
        signature += `${mark.box.x},${mark.box.y},${mark.box.width},${mark.box.height};`
      }
      if (signature !== last) {
        last = signature
        setLayout((tick) => tick + 1)
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [active, elementMarks])

  const addMark = useCallback(
    (mark: NewMark) => {
      const print = viewPrint(host)
      const target = findView(print) ?? addFeedbackView(print)
      updateFeedbackView(target.n, { print })
      const full =
        mark.kind === 'element'
          ? addFeedbackMark<ElementMark>({ ...mark, comment: '', view: target.n, paths: modulePaths(mark.element), crop: undefined })
          : addFeedbackMark<DrawingMark>({ ...mark, comment: '', view: target.n })
      setCurrentView(target.n)
      setOpen(full.n)
      // The view's shot, with this mark drawn; skipped if the screen changed before its turn came.
      shots.current = shots.current.then(async () => {
        const settleCrop = (crop: string | null) => mark.kind === 'element' && setFeedbackCrop(full.n, crop)
        await nextFrame()
        await nextFrame()
        if (!sameView(print, viewPrint(host))) return void settleCrop(null)
        setCurrentView(target.n)
        await nextFrame()
        await nextFrame()
        const box = mark.kind === 'element' && onScreen(mark.element, host) ? boxOf(mark.element) : null
        const shot = await captureViewport().catch(() => null)
        if (shot) updateFeedbackView(target.n, { shot })
        settleCrop(shot && box ? await cropImage(shot, box, innerWidth).catch(() => null) : null)
      })
    },
    [host],
  )

  // Drawings belong to the view they were made on: while the screen shows another, they hide.
  const anyMarks = marks.length > 0
  useEffect(() => {
    if (!active || !anyMarks) return
    const timer = setInterval(() => setCurrentView(findView(viewPrint(host))?.n ?? null), 400)
    return () => clearInterval(timer)
  }, [active, anyMarks, host])

  const clear = useCallback(() => {
    clearFeedbackMarks()
    setOpen(null)
    setCurrentView(null)
  }, [])

  const pick = (event: ReactPointerEvent): Element | null => elementAt(event.clientX, event.clientY, host)

  const onPointerMove = (event: ReactPointerEvent) => {
    if (tool === 'select') {
      const element = pick(event)
      setHover(element ? { box: boxOf(element), name: componentName(element) } : null)
    } else if (draft) {
      const point: Point = [event.clientX, event.clientY]
      setDraft(tool === 'stroke' ? [...draft, point] : [draft[0]!, point])
    }
  }

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    // Keeps the focus in the comment box the click is about to open.
    event.preventDefault()
    setOpen(null)
    if (tool === 'select') {
      const element = pick(event)
      if (element) addMark({ kind: 'element', element, box: boxOf(element), context: getElementContext(element).catch(() => null) })
      return
    }
    ;(event.target as Element).setPointerCapture(event.pointerId)
    setDraft([[event.clientX, event.clientY]])
  }

  const onPointerUp = () => {
    if (!draft || tool === 'select') return
    const first = draft[0]!
    const last = draft[draft.length - 1]!
    const long = Math.hypot(last[0] - first[0], last[1] - first[1]) > 6
    setDraft(null)
    if (long) addMark({ kind: tool, points: draft })
  }

  const sendBundle = async () => {
    if (!marks.length || send.phase === 'sending') return
    setHover(null)
    setOpen(null)
    setSend({ phase: 'sending' })
    try {
      await shots.current
      // The overview: the screen as it is now, with only the marks that belong on it.
      const current = findView(viewPrint(host))?.n ?? null
      setCurrentView(current)
      await nextFrame()
      await nextFrame()
      const saved = await saveCurrentBundle(host, await captureViewport(), current)
      // Sent (or waiting) to the chat that started the preview; with none, it is the clipboard's to paste.
      const delivery = await sendBundleSummary(saved.id)
      const sent = delivery.kind !== 'clipboard' ? delivery : null
      if (!sent) await copyText(saved.summary).catch(() => {})
      clearTimeout(deliveredTimer.current)
      setDelivered(sent ?? { kind: 'clipboard' })
      deliveredTimer.current = setTimeout(() => setDelivered(null), 4000)
      console.info(`[feedback] saved to ${saved.dir}\n${saved.summary}`)
      ;(window as unknown as { __zomfyFeedback?: unknown }).__zomfyFeedback = { ...saved, delivery }
      clear()
      setSend({ phase: 'sent' })
      setTimeout(() => setSend((now) => (now.phase === 'sent' ? { phase: 'idle' } : now)), 1600)
    } catch (error) {
      setSend({ phase: 'failed', error: error instanceof Error ? error.message : String(error) })
    }
  }

  // The shortcut works whatever has the focus: the window's capture phase runs before any layer's
  // own key handling (Radix listens on the document).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isFeedbackShortcut(event)) return
      event.stopImmediatePropagation()
      event.preventDefault()
      toggleFeedbackMode()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Escape closes the open comment, then leaves feedback mode; the dialog or menu under the
  // overlay never sees it (Radix's Escape listener is on the document, after the window).
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      event.preventDefault()
      if (open !== null) setOpen(null)
      else setFeedbackMode(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, open])

  useEffect(() => {
    if (!active) {
      setHover(null)
      setDraft(null)
      setOpen(null)
    }
  }, [active])

  const openMark = marks.find((mark) => mark.n === open) ?? null
  // A pin shows while its element is on screen; a drawing while its view is.
  const shown = marks.filter((mark) => (mark.kind === 'element' ? onScreen(mark.element, host) : mark.view === currentView))

  return (
    <>
      {active && (
        <>
          <div {...CHROME} className="zf-frame" />
          <div
            className="zf-capture"
            style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}
            onPointerMove={onPointerMove}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onWheel={(event) => scrollUnder(event.clientX, event.clientY, event.deltaX, event.deltaY, host)}
          />
          <svg className="zf-marks">
            {shown.map((mark) =>
              mark.kind === 'element' ? (
                <rect key={mark.n} x={mark.box.x} y={mark.box.y} width={mark.box.width} height={mark.box.height} rx={3} fill="none" stroke={INK} strokeWidth={2} />
              ) : (
                <Shape key={mark.n} kind={mark.kind} points={mark.points} />
              ),
            )}
            {draft && tool !== 'select' && <Shape kind={tool} points={draft} />}
          </svg>
          {hover && tool === 'select' && (
            <div {...CHROME} className="zf-hover" style={{ left: hover.box.x, top: hover.box.y, width: hover.box.width, height: hover.box.height }}>
              <div className="zf-hover-box" />
              {hover.name && (
                <span className="zf-hover-name" style={hover.box.y > 22 ? { bottom: '100%', marginBottom: 3 } : { top: '100%', marginTop: 3 }}>
                  {hover.name}
                </span>
              )}
            </div>
          )}
          {shown.map((mark) => {
            const [x, y] = anchorOf(mark)
            return (
              <button
                key={mark.n}
                type="button"
                title={mark.comment || undefined}
                aria-label={t('Mark {n}', { n: mark.n })}
                onClick={() => setOpen(open === mark.n ? null : mark.n)}
                className="zf-pin"
                style={{ left: Math.min(Math.max(x - 11, 2), innerWidth - 24), top: Math.min(Math.max(y - 11, 2), innerHeight - 24) }}
              >
                {mark.n}
              </button>
            )
          })}
          {openMark && (
            <CommentBox
              key={openMark.n}
              mark={openMark}
              onChange={(comment) => setFeedbackComment(openMark.n, comment)}
              onClose={() => setOpen(null)}
              onRemove={() => {
                removeFeedbackMark(openMark.n)
                setOpen(null)
              }}
            />
          )}
        </>
      )}
      {/* In the dev server the toggle floats at the window's edge; in the installed app it is the title bar's. */}
      {(active || DEV_BUILD) && (
        <div {...CHROME} className="zf-dock">
          <div className="zf-toolbar">
            <FeedbackToolButton label={`${active ? t('Leave feedback mode') : t('Feedback mode')} (${SHORTCUT})`} active={active} onClick={toggleFeedbackMode}>
              {active ? <X size={16} /> : <MessageSquarePlus size={16} />}
              {!active && marks.length > 0 && <span className="zf-count">{marks.length}</span>}
            </FeedbackToolButton>
            {active && (
              <>
                <span className="zf-divider" />
                <FeedbackToolButton label={t('Select elements')} active={tool === 'select'} onClick={() => setTool('select')}>
                  <MousePointer2 size={16} />
                </FeedbackToolButton>
                <FeedbackToolButton label={t('Draw')} active={tool === 'stroke'} onClick={() => setTool('stroke')}>
                  <Pencil size={16} />
                </FeedbackToolButton>
                <FeedbackToolButton label={t('Arrow')} active={tool === 'arrow'} onClick={() => setTool('arrow')}>
                  <MoveUpRight size={16} />
                </FeedbackToolButton>
                <FeedbackToolButton label={t('Rectangle')} active={tool === 'rect'} onClick={() => setTool('rect')}>
                  <Square size={16} />
                </FeedbackToolButton>
                <span className="zf-divider" />
                <FeedbackToolButton label={t('Clear')} disabled={!marks.length} onClick={clear}>
                  <Trash2 size={16} />
                </FeedbackToolButton>
                <FeedbackActions send={send} hasMarks={marks.length > 0} onSend={() => void sendBundle()} />
              </>
            )}
          </div>
          {delivered && send.phase !== 'failed' && (
            <span role="status" className="zf-toast" data-delivery={delivered.kind}>
              {delivered.kind === 'sent' ? <ArrowUpRight size={14} /> : delivered.kind === 'queued' ? <Clock size={14} /> : <ClipboardCheck size={14} />}
              {delivered.kind !== 'clipboard' && <span className="zf-toast-title">{delivered.title}</span>}
            </span>
          )}
          {active && send.phase === 'failed' && (
            <span role="alert" className="zf-error" title={send.error}>
              {send.error}
            </span>
          )}
        </div>
      )}
    </>
  )
}

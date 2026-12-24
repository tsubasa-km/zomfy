import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { drawTerminalReplay } from '@zomfy/protocol'
import { subscribeTerminalOutput } from '@/daemon-connection'
import { requestTerminalReplay } from '@/features/terminals'
import { openHref, opensInAppTab } from '@/lib/link-routing'
import { registerFileLinks } from '@/lib/terminal-file-links'
import { CURSOR_WAKE } from '@/lib/terminal-sequences'
import { getState, subscribeStore } from '@/session-store'
import { trackLinkClicks, trackLinkKey } from './terminal-links'
import { keepSelectionFromMousePrograms } from './terminal-selection'

/**
 * How many hidden terminals keep their xterm. Showing one of these again is a DOM reattach; one
 * past the cap was disposed and replays its scrollback from the daemon when shown.
 */
export const MAX_PARKED_TERMINALS = 8

/** What the view showing a terminal handles; absent while the terminal is hidden. */
export type LiveTerminalHandlers = {
  input: (data: string) => void
  /** xterm's custom key handler: false when the view handled the key. */
  key: (event: KeyboardEvent) => boolean
  cwd: () => string
}

/**
 * One xterm with its addons, its live output subscription and the element it draws into. It
 * outlives the view that shows it: a hidden tab's terminal is parked (its element detached, so it
 * does not render) and keeps taking output, so showing the tab again needs no replay.
 */
export type LiveTerminal = {
  readonly terminalId: string
  readonly folderId: string
  readonly startedAt: number | undefined
  readonly xterm: Terminal
  readonly fit: FitAddon
  readonly search: SearchAddon
  readonly element: HTMLDivElement
  handlers: LiveTerminalHandlers | null
  /** Whether the output from before it was shown is drawn; its size stays the output's own until then. */
  ready: boolean
  readonly replayed: Promise<void>
  /** Whether its host draws it with the Windows console (ConPTY). */
  conpty: boolean
  /** The PTY's size as far as known, so showing a terminal again resizes it only when it changed. */
  ptySize: { cols: number; rows: number } | null
}

type Entry = {
  live: LiveTerminal
  /** Not kept in the cache: a second view of a terminal already shown (a chat's inline copy). */
  ephemeral: boolean
  shown: boolean
  lastShown: number
  dispose: () => void
}

const entries = new Map<string, Entry>()
const byLive = new WeakMap<LiveTerminal, Entry>()

type Options = {
  terminalId: string
  folderId: string
  startedAt: number | undefined
  /** The view's element; the terminal's own element goes inside it. */
  host: HTMLElement
  xtermOptions: ConstructorParameters<typeof Terminal>[0]
}

function create(options: Options, ephemeral: boolean): Entry {
  const { terminalId, folderId: folderId, startedAt, host } = options
  const element = document.createElement('div')
  element.style.width = '100%'
  element.style.height = '100%'
  // The app's text spacing would count in the widths xterm measures for its glyphs but not in the
  // rows it draws, so the text would run ahead of its cells, and of the selection, along each line.
  element.style.letterSpacing = 'normal'
  // xterm measures its font when it opens, which needs the element in the document.
  host.appendChild(element)
  // Same route as every other link: a click to the system browser, Mod+click to an in-app tab
  // (docs/specs/terminal-links.md).
  const clickLink = trackLinkClicks(element, {
    hasSelection: () => xterm.hasSelection(),
    mouseTaken: () => xterm.modes.mouseTrackingMode !== 'none'
  })
  const linkKey = trackLinkKey(element)
  const openLink = (event: MouseEvent, uri: string) => {
    clickLink(event, 'web', () => openHref(uri, { inApp: opensInAppTab(event), folderId }))
  }
  const xterm = new Terminal({
    ...options.xtermOptions,
    // The search addon's match decorations and the Unicode widths use proposed APIs.
    allowProposedApi: true,
    // Links a program marks itself (OSC 8, as CLIs print sign-in URLs). They win over the URLs the
    // web links addon finds in the same text, and xterm's own handler opens nothing in the app.
    linkHandler: { activate: openLink }
  })
  const fit = new FitAddon()
  const search = new SearchAddon()
  xterm.loadAddon(fit)
  xterm.loadAddon(search)
  xterm.loadAddon(new WebLinksAddon(openLink))
  // Emoji take two cells, as they do in the shell's own console; xterm's default tables give one.
  xterm.loadAddon(new Unicode11Addon())
  xterm.unicode.activeVersion = '11'
  xterm.open(element)
  xterm.write(CURSOR_WAKE)

  // Live output that arrives before the replay is drawn waits, so the screen stays in order.
  // Output keeps flowing in while the terminal is parked, so it is current when shown again.
  let disposed = false
  const queued: string[] = []
  const unsubscribe = subscribeTerminalOutput(terminalId, (data) => {
    if (live.ready) xterm.write(data)
    else queued.push(data)
  })
  // The replay passes through the sizes its output was written at; only its result is shown.
  element.style.opacity = '0'
  const replayed = requestTerminalReplay(terminalId)
    .then(async (replay) => {
      if (disposed) return
      live.conpty = replay.conptyBuild !== null
      const size = replay.parts.at(-1)
      if (size) live.ptySize = { cols: size.cols, rows: size.rows }
      await drawTerminalReplay(xterm, replay)
    })
    .catch(() => undefined)
    .then(() => {
      if (disposed) return
      for (const data of queued) xterm.write(data)
      queued.length = 0
      live.ready = true
      element.style.opacity = ''
    })
  const live: LiveTerminal = { terminalId, folderId: folderId, startedAt, xterm, fit, search, element, handlers: null, ready: false, replayed, conpty: false, ptySize: null }
  const fileLinks = registerFileLinks(xterm, terminalId, folderId, () => live.handlers?.cwd() ?? '', (release, open) => clickLink(release, 'file', open))
  const mouseSelection = keepSelectionFromMousePrograms(xterm, element)

  const input = xterm.onData((data) => live.handlers?.input(data))
  xterm.attachCustomKeyEventHandler((event) => live.handlers?.key(event) ?? true)

  const entry: Entry = {
    live,
    ephemeral,
    shown: true,
    lastShown: Date.now(),
    dispose: () => {
      if (disposed) return
      disposed = true
      unsubscribe()
      fileLinks.dispose()
      mouseSelection.dispose()
      linkKey.dispose()
      input.dispose()
      xterm.dispose()
      element.remove()
    }
  }
  byLive.set(live, entry)
  return entry
}

function drop(entry: Entry): void {
  entry.dispose()
  if (entries.get(entry.live.terminalId) === entry) entries.delete(entry.live.terminalId)
}

/** Disposes the parked terminals past the cap, least recently shown first. */
function trim(): void {
  const parked = [...entries.values()].filter((e) => !e.shown).sort((a, b) => a.lastShown - b.lastShown)
  for (const entry of parked.slice(0, Math.max(0, parked.length - MAX_PARKED_TERMINALS))) drop(entry)
}

let watching = false
let watchedTerminals: unknown = null

/** A closed terminal's parked xterm goes with it. */
function watchClosedTerminals(): void {
  if (watching) return
  watching = true
  subscribeStore(() => {
    const { terminals } = getState()
    if (terminals === watchedTerminals) return
    watchedTerminals = terminals
    const open = new Set(terminals.map((t) => t.id))
    for (const entry of [...entries.values()]) if (!entry.shown && !open.has(entry.live.terminalId)) drop(entry)
  })
}

/**
 * The xterm to show a terminal with, its element placed in `host`: the parked one when there is
 * one for this run of the shell, else a new one that replays the shell's output.
 */
export function showTerminal(options: Options): LiveTerminal {
  watchClosedTerminals()
  const kept = entries.get(options.terminalId)
  if (kept && (kept.live.startedAt !== options.startedAt || kept.live.folderId !== options.folderId)) {
    // A restart (or a move) starts the screen over.
    if (!kept.shown) drop(kept)
  } else if (kept && !kept.shown) {
    kept.shown = true
    kept.lastShown = Date.now()
    options.host.appendChild(kept.live.element)
    return kept.live
  }
  const current = entries.get(options.terminalId)
  // Shown somewhere already (a terminal tab and its chat's inline copy): this view gets its own.
  const entry = create(options, current !== undefined)
  if (!entry.ephemeral) entries.set(options.terminalId, entry)
  return entry.live
}

/** The view showing `live` went away: its xterm is parked for the next showing, or disposed. */
export function hideTerminal(live: LiveTerminal): void {
  const entry = byLive.get(live)
  if (!entry) return
  live.handlers = null
  if (entry.ephemeral || entries.get(live.terminalId) !== entry) {
    entry.dispose()
    return
  }
  entry.shown = false
  entry.lastShown = Date.now()
  live.element.remove()
  trim()
}

/** For tests and diagnostics: the terminals whose xterm is parked. */
export function parkedTerminalIds(): string[] {
  return [...entries.values()].filter((e) => !e.shown).map((e) => e.live.terminalId)
}

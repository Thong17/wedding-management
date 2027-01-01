/**
 * An opening animation's frames for its players (the intro, its idle loop and the end scene's animated layers),
 * kept so a phone never runs short of memory: every frame is downloaded once for the page and kept compressed
 * (a few tens of KB each), and only the frames around the one showing are kept decoded, ready to draw (an
 * ImageBitmap each, a few MB). Keeping them all decoded (121 frames of 720×1280 are about 450 MB) made Safari on
 * an iPhone throw some away and decode them again in the middle of a swipe, which is what made the intro lag.
 *
 * Downloads: one queue for the whole page, a few at a time, so what shows now isn't held up by what shows later.
 * Each player has a priority: the intro and its idle loop first (they share the connection), the end scene's
 * layers once those are all downloaded (an animated overlay can be many times the intro's size, and shows only
 * once the invitation is open). Within a player:
 * - the intro (scrubbed back and forth: `want`) downloads coarse to fine (frame 0 and the last first, then every
 *   16th, every 8th, …), those around the frame wanted first of all, so a fast swipe always finds one near and
 *   the rest fill in behind it;
 * - a loop (played in time: `keep`) downloads in order, the frames it plays next first.
 *
 * A browser that can't decode them itself (no createImageBitmap), or a frame that can't be fetched, falls back
 * to a plain picture (<img>) for that frame.
 */

/** A frame ready to draw. */
export type Picture = ImageBitmap | HTMLImageElement

/** How much decoded frames may take: the intro's, and each loop's (an idle loop, an end-scene layer). */
export const INTRO_BUDGET = 100 * 1024 * 1024
export const LOOP_BUDGET = 40 * 1024 * 1024
const MIN_WINDOW = 8
/** Downloads at once, for the whole page; decodes at once, per player (decoding runs off the page's own thread). */
const PARALLEL_FETCHES = 6
const PARALLEL_DECODES = 2
/** Of the frames kept decoded, the share ahead of the frame wanted, in the direction it moves. */
const AHEAD = 0.7

/** Download priorities: lower first. */
export const NOW = 0
export const LATER = 1

/** How many frames to keep decoded: as many as fit in the budget, at least MIN_WINDOW. */
export function windowSize(width: number, height: number, budget = INTRO_BUDGET): number {
  const bytes = Math.max(1, width || 720) * Math.max(1, height || 1280) * 4
  return Math.max(MIN_WINDOW, Math.floor(budget / bytes))
}

/** The frames to keep decoded around `n`, moving in `direction` (1 forward, -1 back): [first, last]. */
export function windowRange(n: number, direction: 1 | -1, count: number, size: number): [number, number] {
  if (size >= count) return [0, count - 1]
  const ahead = Math.ceil((size - 1) * AHEAD)
  const behind = size - 1 - ahead
  let lo = direction > 0 ? n - behind : n - ahead
  let hi = direction > 0 ? n + ahead : n + behind
  if (lo < 0) [lo, hi] = [0, hi - lo]
  if (hi > count - 1) [lo, hi] = [Math.max(0, lo - (hi - (count - 1))), count - 1]
  return [lo, hi]
}

/** How coarse a frame is: 0 for every 16th, 1 for every 8th, … 4 for the rest (finer ones fill in later). */
export function coarseness(n: number): number {
  return n % 16 === 0 ? 0 : n % 8 === 0 ? 1 : n % 4 === 0 ? 2 : n % 2 === 0 ? 3 : 4
}

/** The order to download a sequence in: the first and last frames, then every 16th, 8th, 4th, 2nd, then the rest. */
export function loadOrder(count: number): number[] {
  const order: number[] = []
  const seen = new Set<number>()
  const add = (n: number) => {
    if (n >= 0 && n < count && !seen.has(n)) {
      seen.add(n)
      order.push(n)
    }
  }
  add(0)
  add(count - 1)
  for (const stride of [16, 8, 4, 2, 1]) for (let n = 0; n < count; n += stride) add(n)
  return order
}

/** Each frame's download, shared by every player on the page; null if it couldn't be fetched. */
const BLOBS = new Map<string, Promise<Blob | null>>()
export function frameBlob(url: string): Promise<Blob | null> {
  let blob = BLOBS.get(url)
  if (!blob) {
    blob = fetch(url)
      .then((res) => (res.ok ? res.blob() : null))
      .catch(() => null)
    BLOBS.set(url, blob)
  }
  return blob
}
/** Downloads done (or failed), and those under way, for the whole page. */
const DONE = new Map<string, Blob | null>()
const LOADING = new Set<string>()

/**
 * The players on the page, asked for their next download by priority. Within one: first the frames each shows
 * next (those it keeps decoded), taking turns; then the rest, an intro's before a loop's (a loop's next frames
 * keep coming first as it plays, so the rest of it can wait for the intro's).
 */
const PLAYERS = new Set<FrameWindow>()
let turn = 0
function nextDownload(): string | null {
  const players = [...PLAYERS]
  for (const priority of [...new Set(players.map((p) => p.priority))].sort((a, b) => a - b)) {
    const group = players.filter((p) => p.priority === priority)
    const passes: [FrameWindow[], boolean][] = [
      [group, false],
      [group.filter((p) => !p.played), true],
      [group.filter((p) => p.played), true],
    ]
    for (const [some, rest] of passes) {
      for (let k = 0; k < some.length; k++) {
        const url = some[(turn + k) % some.length].nextDownload(rest)
        if (url) {
          turn++
          return url
        }
      }
    }
  }
  return null
}
/**
 * Start the downloads most needed, as many as may run. A moment later, not at once: the players made together
 * (a page's end scene is made just before its intro) are all there by then, so the first turn is the intro's.
 */
let queued = false
function download() {
  if (queued) return
  queued = true
  queueMicrotask(() => {
    queued = false
    startDownloads()
  })
}
function startDownloads() {
  while (LOADING.size < PARALLEL_FETCHES) {
    const url = nextDownload()
    if (!url) return
    LOADING.add(url)
    void frameBlob(url).then((blob) => {
      DONE.set(url, blob)
      LOADING.delete(url)
      for (const player of [...PLAYERS]) player.downloaded()
      startDownloads()
    })
  }
}

/** Whether a frame has downloaded (or failed to): for tests. */
export const isDownloaded = (url: string) => DONE.has(url)

const canDecode = () => typeof createImageBitmap === 'function'

export interface FrameWindowOptions {
  /** Its downloads' turn: NOW (the default: the intro, its idle loop) or LATER (the end scene, until it shows). */
  priority?: number
  /** Played in time (a loop: `keep`), not scrubbed back and forth (the intro: `want`): downloaded in order. */
  played?: boolean
  /** Only downloading, nothing decoded (prefetchFrames: no player yet). */
  downloadOnly?: boolean
  /** A download finished (any player's: see `downloadedCount`, `loaded`). */
  onDownloaded?: () => void
}

export class FrameWindow {
  private turnOf: number
  readonly played: boolean
  private downloadOnly: boolean
  private onDownloaded?: () => void
  private bitmaps = new Map<number, ImageBitmap>()
  private stale = new Map<number, ImageBitmap>() // (redecode) drawn meanwhile, until each is decoded again
  private generation = 0 // a decode begun before a redecode is not kept
  private pictures = new Map<number, HTMLImageElement>() // the fallback: plain pictures, also kept only in the window
  private decoding = new Set<number>()
  private missing = new Set<number>() // couldn't be loaded at all: passed over (the nearest one shows)
  private order: number[]
  private at = 0
  private direction: 1 | -1 = 1
  private listed: number[] | null = null // `keep`: the frames a play needs next, most needed first
  private kept = new Set<number>()
  private complete = false // every frame downloaded (or failed to): nothing more to ask for
  private allDownloaded = false // (loaded, once true)
  private disposed = false

  /** `onReady(n)`: frame n became ready to draw. */
  constructor(
    private template: string,
    private count: number,
    private size: number,
    private onReady: (n: number) => void,
    options: FrameWindowOptions = {},
  ) {
    this.turnOf = options.priority ?? NOW
    this.played = !!options.played
    this.downloadOnly = !!options.downloadOnly
    this.onDownloaded = options.onDownloaded
    this.order = this.played ? Array.from({ length: count }, (_, i) => i) : loadOrder(count)
    if (this.played) this.listed = this.order.slice(0, size)
    PLAYERS.add(this)
    this.pump()
  }

  /** Its downloads' turn (NOW or LATER): an end scene's comes forward once it shows. */
  get priority(): number {
    return this.turnOf
  }
  set priority(priority: number) {
    if (priority === this.turnOf) return
    this.turnOf = priority
    download()
  }

  private url(n: number) {
    return this.template.replace('{n}', String(n))
  }

  /** The frame wanted now, and which way it is moving: keeps the frames around it decoded (the intro). */
  want(n: number, direction: 1 | -1 = this.direction) {
    n = Math.max(0, Math.min(this.count - 1, n))
    if (!this.listed && n === this.at && direction === this.direction) return
    this.listed = null
    this.at = n
    this.direction = direction
    this.pump()
  }

  /** The frames a play needs next, most needed first: keeps those decoded, and only those (a loop). */
  keep(frames: number[]) {
    const list: number[] = []
    for (const n of frames) if (n >= 0 && n < this.count && !list.includes(n) && list.length < this.size) list.push(n)
    const before = this.listed
    if (before && list.length === before.length && list.every((n, i) => n === before[i])) return
    this.listed = list
    this.pump()
  }

  /** Every frame downloaded (or failed to): a play can then run through without waiting on the network. */
  get loaded(): boolean {
    if (!this.allDownloaded) this.allDownloaded = this.order.every((i) => DONE.has(this.url(i)))
    return this.allDownloaded
  }

  /** How many of its frames, from the first in its order (a play's: frame 0 on), have downloaded (or failed to). */
  get downloadedRun(): number {
    let n = 0
    while (n < this.order.length && DONE.has(this.url(this.order[n]))) n++
    return n
  }

  /** How many of its frames have downloaded (or failed to), in any order. */
  get downloadedCount(): number {
    let n = 0
    for (let i = 0; i < this.count; i++) if (DONE.has(this.url(i))) n++
    return n
  }

  /** Frame n, if it is ready to draw. */
  get(n: number): Picture | undefined {
    const bitmap = this.bitmaps.get(n) ?? this.stale.get(n)
    if (bitmap) return bitmap
    const img = this.pictures.get(n)
    return img?.complete && img.naturalWidth ? img : undefined
  }

  /** Frame n is ready to draw, or can't be loaded at all (passed over). */
  ready(n: number): boolean {
    return !!this.get(n) || this.missing.has(n)
  }

  /** The ready frame nearest to n (the earlier one of two as near), or null while there is none. */
  nearest(n: number): { n: number; picture: Picture } | null {
    const exact = this.get(n)
    if (exact) return { n, picture: exact }
    let best: number | null = null
    for (const i of [...this.bitmaps.keys(), ...this.stale.keys(), ...this.pictures.keys()]) {
      if (!this.get(i)) continue
      const d = Math.abs(i - n)
      if (best == null || d < Math.abs(best - n) || (d === Math.abs(best - n) && i < best)) best = i
    }
    return best == null ? null : { n: best, picture: this.get(best)! }
  }

  /** How many frames are decoded now (for tests and debugging). */
  get decoded(): number {
    return this.bitmaps.size + [...this.pictures.values()].filter((img) => img.complete && img.naturalWidth).length
  }

  /**
   * Decode the frames it keeps again, from the downloads it already has (nothing is fetched again): back on a page
   * a phone left hidden for a while, the decoded frames may have lost their memory and draw as garbage. Each one
   * still draws until its new copy is ready, which `onReady` then announces as for any frame.
   */
  redecode() {
    if (this.disposed) return
    this.generation++
    this.decoding.clear()
    for (const [i, bitmap] of this.bitmaps) {
      this.stale.get(i)?.close()
      this.stale.set(i, bitmap)
    }
    this.bitmaps.clear()
    this.pump()
  }

  dispose() {
    this.disposed = true
    PLAYERS.delete(this)
    for (const bitmap of this.bitmaps.values()) bitmap.close()
    for (const bitmap of this.stale.values()) bitmap.close()
    this.bitmaps.clear()
    this.stale.clear()
    this.pictures.clear()
    download() // its turn goes to the others
  }

  /** Its next download (for the page's queue): of the frames it keeps, or (`rest`) of all of them, in its order. */
  nextDownload(rest = true): string | null {
    if (this.disposed || this.complete) return null
    for (const i of rest ? this.order : this.downloadFirst()) {
      const url = this.url(i)
      if (!DONE.has(url) && !LOADING.has(url)) return url
    }
    if (rest) this.complete = this.order.every((i) => DONE.has(this.url(i)))
    return null
  }

  /** A download finished (any player's): decode what it may have brought. */
  downloaded() {
    this.pump()
    this.onDownloaded?.()
  }

  /** The frames to keep decoded, most needed first: a play's next ones, or the intro's around the frame wanted. */
  private wanted(): number[] {
    if (this.listed) return this.listed
    const [lo, hi] = windowRange(this.at, this.direction, this.count, this.size)
    const near: number[] = []
    for (let i = lo; i <= hi; i++) near.push(i)
    const distance = (i: number) => {
      const d = (i - this.at) * this.direction
      return d >= 0 ? d : -d + 0.5
    }
    return near.sort((a, b) => distance(a) - distance(b))
  }

  /** The intro: the window's frames coarse to fine (so a few spread over it come in first); a play: in its order. */
  private downloadFirst(): number[] {
    const wanted = this.wanted()
    if (this.listed) return wanted
    const distance = (i: number) => Math.abs(i - this.at)
    return [...wanted].sort((a, b) => coarseness(a) - coarseness(b) || distance(a) - distance(b))
  }

  /** The intro: the downloaded frame nearest to the one wanted (the earlier of two as near), or null while none is. */
  private nearestDownloaded(): number | null {
    for (let d = 0; d < this.count; d++) {
      for (const i of [this.at - d, this.at + d]) {
        if (i >= 0 && i < this.count && DONE.get(this.url(i))) return i
      }
    }
    return null
  }

  /**
   * Drop what is no longer wanted, then start the downloads and decodes most needed. For the intro, the
   * downloaded frame nearest to the one wanted is always kept too, even outside the window: when the guest
   * scrolls past what has downloaded so far, it is what shows, rather than nothing new until the frames around
   * arrive. A play instead waits on the frame it needs.
   */
  private pump() {
    if (this.disposed) return
    if (this.downloadOnly) return download()
    const wanted = this.wanted()
    const anchor = this.listed ? null : this.nearestDownloaded()
    const keep = new Set(wanted)
    if (anchor != null) keep.add(anchor)
    this.kept = keep
    for (const [i, bitmap] of this.bitmaps) {
      if (!keep.has(i)) {
        bitmap.close()
        this.bitmaps.delete(i)
      }
    }
    for (const [i, bitmap] of this.stale) {
      if (!keep.has(i)) {
        bitmap.close()
        this.stale.delete(i)
      }
    }
    for (const i of this.pictures.keys()) if (!keep.has(i)) this.pictures.delete(i)

    download()
    // Decodes: the nearest downloaded frame, then the frames wanted that are downloaded, most needed first.
    for (const i of anchor != null ? [anchor, ...wanted] : wanted) {
      if (this.decoding.size >= PARALLEL_DECODES) break
      this.decode(i)
    }
  }

  private decode(n: number) {
    if (this.bitmaps.has(n) || this.pictures.has(n) || this.decoding.has(n) || this.missing.has(n)) return
    const blob = DONE.get(this.url(n))
    if (blob === undefined) return // not downloaded yet
    if (!blob || !canDecode()) return this.fallback(n)
    this.decoding.add(n)
    const generation = this.generation
    createImageBitmap(blob).then(
      (bitmap) => {
        if (generation !== this.generation) return bitmap.close() // begun before a redecode: decoded again
        this.decoding.delete(n)
        if (this.disposed || !this.kept.has(n)) bitmap.close() // no longer wanted
        else {
          this.bitmaps.set(n, bitmap)
          this.dropStale(n)
          this.onReady(n)
        }
        this.pump()
      },
      () => {
        if (generation !== this.generation) return
        this.decoding.delete(n)
        this.dropStale(n)
        this.fallback(n)
        this.pump()
      },
    )
  }

  private dropStale(n: number) {
    this.stale.get(n)?.close()
    this.stale.delete(n)
  }

  /** A plain picture for frame n, where it can't be decoded here: the browser loads and decodes it itself. */
  private fallback(n: number) {
    if (this.pictures.has(n) || this.disposed || typeof Image === 'undefined') return
    const img = new Image()
    img.decoding = 'async'
    this.pictures.set(n, img)
    img.onload = () => {
      if (this.pictures.get(n) === img) this.onReady(n)
    }
    img.onerror = () => {
      if (this.pictures.get(n) !== img) return
      this.pictures.delete(n)
      this.missing.add(n)
      this.onReady(n)
    }
    img.src = this.url(n)
  }
}

/** A sequence of frames to download ahead of its player: its address pattern ("…/f{n}.webp"), how many, how played. */
export interface FrameSequence {
  template: string
  count: number
  /** Played in time (an idle loop: in order), else scrubbed (the intro: coarse to fine). */
  played?: boolean
}

/**
 * Downloads every frame of these sequences ahead of their players (the guest page's loading screen), in the page's
 * queue and in the order their players would ask for them, decoding nothing: the players, made later, find them
 * downloaded and only decode them. `onProgress` (0–1) as they come in; `done` once all are in (or failed).
 * `stop()` lets go (downloads under way still finish and stay; the players ask for the rest themselves).
 */
export function prefetchFrames(sequences: FrameSequence[], onProgress?: (share: number) => void): { done: Promise<void>; stop: () => void } {
  const total = sequences.reduce((sum, s) => sum + Math.max(0, s.count), 0)
  let windows: FrameWindow[] = []
  let finish: () => void = () => {}
  const done = new Promise<void>((resolve) => (finish = resolve))
  const stop = () => {
    for (const w of windows) w.dispose()
    windows = []
    finish()
  }
  const check = () => {
    if (!windows.length) return
    const arrived = windows.reduce((sum, w) => sum + w.downloadedCount, 0)
    onProgress?.(total ? arrived / total : 1)
    if (windows.every((w) => w.loaded)) stop()
  }
  if (!total) {
    onProgress?.(1)
    finish()
    return { done, stop }
  }
  windows = sequences
    .filter((s) => s.count > 0)
    .map((s) => new FrameWindow(s.template, s.count, 1, () => {}, { played: s.played, downloadOnly: true, onDownloaded: check }))
  check() // (all already downloaded on this page)
  return { done, stop }
}

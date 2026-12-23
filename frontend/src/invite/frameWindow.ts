/**
 * An opening animation's frames for its player (InviteSequence), kept so a phone never runs short of memory:
 * every frame is downloaded once for the page and kept compressed (a few tens of KB each), and only the frames
 * around the one showing are kept decoded, ready to draw (an ImageBitmap each, a few MB). Keeping them all
 * decoded (121 frames of 720×1280 are about 450 MB) made Safari on an iPhone throw some away and decode them again
 * in the middle of a swipe, which is what made the intro lag.
 *
 * Frames download coarse to fine (frame 0 and the last first, then every 16th, every 8th, …), and those around
 * the frame wanted first of all, so a fast swipe always finds one near and the rest fill in behind it.
 * A browser that can't decode them itself (no createImageBitmap), or a frame that can't be fetched, falls back
 * to a plain picture (<img>) for that frame.
 */

/** A frame ready to draw. */
export type Picture = ImageBitmap | HTMLImageElement

/** How much decoded frames may take, per player. */
const BUDGET_BYTES = 100 * 1024 * 1024
const MIN_WINDOW = 8
/** Downloads at once, and decodes at once (decoding runs off the page's own thread). */
const PARALLEL_FETCHES = 6
const PARALLEL_DECODES = 2
/** Of the frames kept decoded, the share ahead of the frame wanted, in the direction it moves. */
const AHEAD = 0.7

/** How many frames to keep decoded: as many as fit in the budget, at least MIN_WINDOW. */
export function windowSize(width: number, height: number): number {
  const bytes = Math.max(1, width || 720) * Math.max(1, height || 1280) * 4
  return Math.max(MIN_WINDOW, Math.floor(BUDGET_BYTES / bytes))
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
/** A download already done (or failed), without waiting: undefined while it isn't. */
const DONE = new Map<string, Blob | null>()
function settledBlob(url: string): Blob | null | undefined {
  return DONE.get(url)
}

const canDecode = () => typeof createImageBitmap === 'function'

export class FrameWindow {
  private bitmaps = new Map<number, ImageBitmap>()
  private pictures = new Map<number, HTMLImageElement>() // the fallback: plain pictures, also kept only in the window
  private decoding = new Set<number>()
  private fetching = new Set<number>()
  private missing = new Set<number>() // couldn't be loaded at all: passed over (the nearest one shows)
  private order: number[]
  private at = 0
  private direction: 1 | -1 = 1
  private disposed = false

  /** `onReady(n)`: frame n became ready to draw. */
  constructor(
    private template: string,
    private count: number,
    private size: number,
    private onReady: (n: number) => void,
  ) {
    this.order = loadOrder(count)
    this.pump()
  }

  private url(n: number) {
    return this.template.replace('{n}', String(n))
  }

  /** The frame wanted now, and which way it is moving: keeps the frames around it decoded. */
  want(n: number, direction: 1 | -1 = this.direction) {
    if (n === this.at && direction === this.direction) return
    this.at = Math.max(0, Math.min(this.count - 1, n))
    this.direction = direction
    this.pump()
  }

  /** Frame n, if it is ready to draw. */
  get(n: number): Picture | undefined {
    const bitmap = this.bitmaps.get(n)
    if (bitmap) return bitmap
    const img = this.pictures.get(n)
    return img?.complete && img.naturalWidth ? img : undefined
  }

  ready(n: number): boolean {
    return !!this.get(n) || this.missing.has(n)
  }

  /** The ready frame nearest to n (the earlier one of two as near), or null while there is none. */
  nearest(n: number): { n: number; picture: Picture } | null {
    const exact = this.get(n)
    if (exact) return { n, picture: exact }
    let best: number | null = null
    for (const i of [...this.bitmaps.keys(), ...this.pictures.keys()]) {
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

  dispose() {
    this.disposed = true
    for (const bitmap of this.bitmaps.values()) bitmap.close()
    this.bitmaps.clear()
    this.pictures.clear()
  }

  /** The window's frames, nearest to the frame wanted first (those ahead before those as far behind). */
  private nearFirst(): number[] {
    const [lo, hi] = windowRange(this.at, this.direction, this.count, this.size)
    const near: number[] = []
    for (let i = lo; i <= hi; i++) near.push(i)
    const distance = (i: number) => {
      const d = (i - this.at) * this.direction
      return d >= 0 ? d : -d + 0.5
    }
    return near.sort((a, b) => distance(a) - distance(b))
  }

  /** The downloaded frame nearest to the one wanted (the earlier of two as near), or null while none is. */
  private nearestDownloaded(): number | null {
    for (let d = 0; d < this.count; d++) {
      for (const i of [this.at - d, this.at + d]) {
        if (i >= 0 && i < this.count && settledBlob(this.url(i))) return i
      }
    }
    return null
  }

  /**
   * Drop what has left the window, then start the downloads and decodes most needed. The downloaded frame
   * nearest to the one wanted is always kept too, even outside the window: when the guest scrolls past what has
   * downloaded so far, it is what shows, rather than nothing new until the frames around arrive.
   */
  private pump() {
    if (this.disposed) return
    const near = this.nearFirst()
    const anchor = this.nearestDownloaded()
    const keep = new Set(near)
    if (anchor != null) keep.add(anchor)
    for (const [i, bitmap] of this.bitmaps) {
      if (!keep.has(i)) {
        bitmap.close()
        this.bitmaps.delete(i)
      }
    }
    for (const i of this.pictures.keys()) if (!keep.has(i)) this.pictures.delete(i)

    // Downloads: the window's frames first, coarse to fine there too (so a few spread over it come in first),
    // then the rest of the sequence coarse to fine.
    const distance = (i: number) => Math.abs(i - this.at)
    const windowFirst = [...near].sort((a, b) => coarseness(a) - coarseness(b) || distance(a) - distance(b))
    for (const i of [...windowFirst, ...this.order]) {
      if (this.fetching.size >= PARALLEL_FETCHES) break
      this.fetch(i)
    }
    // Decodes: the nearest downloaded frame, then the window's frames that are downloaded, nearest first.
    for (const i of anchor != null ? [anchor, ...near] : near) {
      if (this.decoding.size >= PARALLEL_DECODES) break
      this.decode(i)
    }
  }

  private fetch(n: number) {
    const url = this.url(n)
    if (this.fetching.has(n) || DONE.has(url)) return
    this.fetching.add(n)
    void frameBlob(url).then((blob) => {
      DONE.set(url, blob)
      this.fetching.delete(n)
      this.pump()
    })
  }

  private decode(n: number) {
    if (this.bitmaps.has(n) || this.pictures.has(n) || this.decoding.has(n) || this.missing.has(n)) return
    const url = this.url(n)
    const blob = settledBlob(url)
    if (blob === undefined) return // not downloaded yet
    if (!blob || !canDecode()) return this.fallback(n)
    this.decoding.add(n)
    createImageBitmap(blob).then(
      (bitmap) => {
        this.decoding.delete(n)
        const [lo, hi] = windowRange(this.at, this.direction, this.count, this.size)
        if (this.disposed || ((n < lo || n > hi) && n !== this.nearestDownloaded())) bitmap.close() // no longer wanted
        else {
          this.bitmaps.set(n, bitmap)
          this.onReady(n)
        }
        this.pump()
      },
      () => {
        this.decoding.delete(n)
        this.fallback(n)
        this.pump()
      },
    )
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

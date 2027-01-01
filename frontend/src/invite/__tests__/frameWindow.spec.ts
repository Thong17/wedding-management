import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FrameWindow, LATER, LOOP_BUDGET, loadOrder, prefetchFrames, windowRange, windowSize } from '@/invite/frameWindow'

describe('frame window helpers', () => {
  it('downloads the first and last frames first, then coarse to fine, each frame once', () => {
    const order = loadOrder(40)
    expect(order.slice(0, 5)).toEqual([0, 39, 16, 32, 8])
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i))
    expect(order.indexOf(24)).toBeLessThan(order.indexOf(4)) // every 8th before every 4th
    expect(loadOrder(1)).toEqual([0])
  })

  it('keeps more frames ahead than behind, in the way they move, within the sequence', () => {
    expect(windowRange(50, 1, 121, 11)).toEqual([47, 57])
    expect(windowRange(50, -1, 121, 11)).toEqual([43, 53])
    expect(windowRange(0, 1, 121, 11)).toEqual([0, 10])
    expect(windowRange(120, 1, 121, 11)).toEqual([110, 120])
    expect(windowRange(3, 1, 5, 11)).toEqual([0, 4])
  })

  it('keeps as many decoded frames as fit in about 100 MB, at least 8', () => {
    expect(windowSize(720, 1280)).toBe(28)
    expect(windowSize(1920, 1080)).toBe(12)
    expect(windowSize(4000, 4000)).toBe(8)
    expect(windowSize(0, 0)).toBe(28) // not known: as a phone's frames
    expect(windowSize(720, 1280, LOOP_BUDGET)).toBe(11) // a loop's: about 40 MB
  })
})

describe('FrameWindow', () => {
  const closed: string[] = []
  const fetched: string[] = []
  let failing = new Set<string>()
  beforeEach(() => {
    closed.length = 0
    fetched.length = 0
    failing = new Set()
    vi.stubGlobal('fetch', (url: string) => {
      fetched.push(url)
      return Promise.resolve(failing.has(url) ? { ok: false } : { ok: true, blob: () => Promise.resolve({ url }) })
    })
    vi.stubGlobal('createImageBitmap', (blob: { url: string }) =>
      Promise.resolve({ url: blob.url, width: 9, height: 16, close: () => closed.push(blob.url) }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  async function settle() {
    for (let i = 0; i < 20; i++) await flushPromises()
  }

  it('decodes the frames around the one wanted, and lets go of those it leaves behind', async () => {
    const ready: number[] = []
    const frames = new FrameWindow('/a/f{n}.webp', 40, 8, (n) => ready.push(n))
    await settle()
    expect(frames.decoded).toBe(8)
    expect(frames.get(0)).toBeTruthy()
    expect(frames.get(20)).toBeUndefined()
    frames.want(30, 1)
    await settle()
    expect(frames.get(30)).toBeTruthy()
    expect(frames.decoded).toBe(8)
    expect(closed).toContain('/a/f0.webp')
    frames.dispose()
    expect(closed).toContain('/a/f30.webp')
  })

  it('decodes its frames again from what it downloaded, drawing the old ones until each new one is ready', async () => {
    const ready: number[] = []
    const frames = new FrameWindow('/r/f{n}.webp', 4, 8, (n) => ready.push(n))
    await settle()
    const before = frames.get(0)
    const downloads = fetched.length
    ready.length = 0
    frames.redecode()
    expect(frames.get(0)).toBe(before) // still drawn meanwhile
    await settle()
    expect(frames.get(0)).not.toBe(before)
    expect(frames.get(0)).toMatchObject({ url: '/r/f0.webp' })
    expect(closed.filter((url) => url.startsWith('/r/'))).toHaveLength(4) // the old copies let go
    expect([...ready].sort()).toEqual([0, 1, 2, 3]) // each announced again
    expect(fetched.length).toBe(downloads) // nothing fetched again
    frames.dispose()
    expect(closed.filter((url) => url.startsWith('/r/'))).toHaveLength(8)
  })

  it('shows the nearest ready frame while the one wanted is not ready yet', async () => {
    const frames = new FrameWindow('/b/f{n}.webp', 40, 8, () => {})
    await settle()
    expect(frames.nearest(3)?.n).toBe(3)
    frames.want(30, 1) // far away: not decoded yet, and frames 0–7 already let go
    expect(frames.nearest(30)).toBeNull()
    await settle()
    expect(frames.nearest(30)?.n).toBe(30)
    frames.dispose()
  })

  it("falls back to a plain picture for a frame that can't be downloaded", async () => {
    failing.add('/c/f2.webp')
    const frames = new FrameWindow('/c/f{n}.webp', 5, 8, () => {})
    await settle()
    expect(frames.get(1)).toMatchObject({ url: '/c/f1.webp' })
    const picture = (frames as unknown as { pictures: Map<number, HTMLImageElement> }).pictures.get(2)
    expect(picture?.src).toContain('/c/f2.webp')
    frames.dispose()
  })

  it("downloads the end scene's frames only once the intro's are all in, even when the end scene is made first", async () => {
    const scene = new FrameWindow('/later/f{n}.webp', 4, 8, () => {}, { priority: LATER, played: true })
    const intro = new FrameWindow('/now/f{n}.webp', 20, 8, () => {})
    await settle()
    expect(fetched).toHaveLength(24)
    const firstLater = fetched.findIndex((url) => url.startsWith('/later/'))
    expect(fetched.slice(0, firstLater).filter((url) => url.startsWith('/now/'))).toHaveLength(20)
    expect(fetched.slice(firstLater)).toEqual(['/later/f0.webp', '/later/f1.webp', '/later/f2.webp', '/later/f3.webp']) // in order
    scene.dispose()
    intro.dispose()
  })

  it("downloads what each shows next first, then the rest of the intro before the rest of a loop", async () => {
    const intro = new FrameWindow('/i/f{n}.webp', 20, 4, () => {})
    const loop = new FrameWindow('/l/f{n}.webp', 10, 2, () => {}, { played: true })
    await settle()
    expect(fetched.slice(0, 6).filter((url) => url.startsWith('/l/'))).toEqual(['/l/f0.webp', '/l/f1.webp']) // its next frames, early
    const lastIntro = Math.max(...fetched.map((url, i) => (url.startsWith('/i/') ? i : -1)))
    expect(fetched.indexOf('/l/f2.webp')).toBeGreaterThan(lastIntro) // the rest of it after the whole intro
    intro.dispose()
    loop.dispose()
  })

  it("brings an end scene's downloads forward once it shows", async () => {
    const intro = new FrameWindow('/i2/f{n}.webp', 30, 4, () => {})
    const scene = new FrameWindow('/s2/f{n}.webp', 3, 8, () => {}, { priority: LATER, played: true })
    scene.priority = 0 // the invitation is open
    await settle()
    expect(fetched.findIndex((url) => url.startsWith('/s2/'))).toBeLessThan(10)
    intro.dispose()
    scene.dispose()
  })

  it('tells once every frame has downloaded, a failed one counted, and how many have in a row', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((r) => (release = r))
    vi.stubGlobal('fetch', (url: string) =>
      (url.endsWith('f5.webp') ? held : Promise.resolve()).then(() =>
        url.endsWith('f3.webp') ? { ok: false } : { ok: true, blob: () => Promise.resolve({ url }) },
      ),
    )
    const frames = new FrameWindow('/done/f{n}.webp', 8, 4, () => {}, { played: true })
    await settle()
    expect(frames.loaded).toBe(false) // frame 5 still on its way (frame 3 failed: done with)
    expect(frames.downloadedRun).toBe(5) // 0–4 in a row (3 failed: done with), not 6 and 7 past the gap
    release()
    await settle()
    expect(frames.loaded).toBe(true)
    expect(frames.downloadedRun).toBe(8)
    frames.dispose()
  })

  it('downloads a whole sequence ahead of its player, decoding nothing, which then finds it downloaded', async () => {
    const decoded: string[] = []
    vi.stubGlobal('createImageBitmap', (blob: { url: string }) => {
      decoded.push(blob.url)
      return Promise.resolve({ url: blob.url, width: 9, height: 16, close: () => {} })
    })
    const progress: number[] = []
    const pre = prefetchFrames([{ template: '/pre/f{n}.webp', count: 10 }, { template: '/pre/idle-f{n}.webp', count: 4, played: true }], (p) => progress.push(p))
    await pre.done
    expect(fetched.filter((u) => u.startsWith('/pre/f'))).toHaveLength(10)
    expect(fetched.filter((u) => u.startsWith('/pre/idle-f'))).toEqual(['/pre/idle-f0.webp', '/pre/idle-f1.webp', '/pre/idle-f2.webp', '/pre/idle-f3.webp']) // a loop: in order
    expect(fetched.indexOf('/pre/f9.webp')).toBeLessThan(fetched.indexOf('/pre/f1.webp')) // the intro: coarse to fine
    expect(decoded).toEqual([]) // only downloaded
    expect(progress.at(-1)).toBe(1)
    expect(progress.every((p, i) => i === 0 || p >= progress[i - 1])).toBe(true)
    const before = fetched.length
    const player = new FrameWindow('/pre/f{n}.webp', 10, 4, () => {})
    await settle()
    expect(fetched.length).toBe(before) // nothing downloaded again
    expect(player.get(0)).toBeTruthy() // just decoded
    player.dispose()
  })

  it('lets a prefetch go when stopped, and is done at once with nothing to download', async () => {
    const pre = prefetchFrames([{ template: '/stop/f{n}.webp', count: 50 }])
    pre.stop()
    await pre.done
    await settle()
    expect(fetched.filter((u) => u.startsWith('/stop/')).length).toBeLessThan(50) // what was under way, no more
    const none = prefetchFrames([])
    await none.done
  })

  it('keeps decoded just the frames a play needs next', async () => {
    const frames = new FrameWindow('/loop/f{n}.webp', 30, 4, () => {}, { played: true })
    await settle()
    expect([0, 1, 2, 3].every((n) => frames.get(n))).toBe(true)
    expect(frames.decoded).toBe(4)
    frames.keep([10, 11, 12, 13, 14, 15]) // at most the window's size
    await settle()
    expect([10, 11, 12, 13].every((n) => frames.get(n))).toBe(true)
    expect(frames.get(14)).toBeUndefined()
    expect(frames.decoded).toBe(4)
    expect(closed).toContain('/loop/f0.webp')
    frames.dispose()
  })
})

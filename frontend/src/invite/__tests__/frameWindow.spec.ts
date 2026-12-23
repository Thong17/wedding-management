import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FrameWindow, loadOrder, windowRange, windowSize } from '@/invite/frameWindow'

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
  })
})

describe('FrameWindow', () => {
  const closed: string[] = []
  let failing = new Set<string>()
  beforeEach(() => {
    closed.length = 0
    failing = new Set()
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(failing.has(url) ? { ok: false } : { ok: true, blob: () => Promise.resolve({ url }) }),
    )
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
})

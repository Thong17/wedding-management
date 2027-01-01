import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteSequence from '@/components/invite/InviteSequence.vue'
import type { InviteOpening } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

// jsdom loads no pictures and draws nothing: drawing is counted. Frames in `cached` are already on the page
// (loaded before).
const cached = vi.hoisted(() => new Set<string>())
const redecoded = vi.hoisted(() => [] as string[])
// The intro's and its idle loop's frames (frameWindow.ts): each ready a moment after the window is made, or from the start if
// `cached`. Drawn pictures carry their address.
vi.mock('@/invite/frameWindow', async (original) => {
  class FakeWindow {
    private done = new Set<number>()
    constructor(
      private template: string,
      private count: number,
      _size: number,
      onReady: (n: number) => void,
    ) {
      for (let n = 0; n < count; n++) if (cached.has(this.url(n))) this.done.add(n)
      void Promise.resolve().then(() => {
        for (let n = 0; n < count; n++) {
          this.done.add(n)
          onReady(n)
        }
      })
    }
    url(n: number) {
      return this.template.replace('{n}', String(n))
    }
    want() {}
    keep() {}
    redecode() {
      redecoded.push(this.template)
    }
    get(n: number) {
      return this.done.has(n) ? { url: this.url(n), width: 9, height: 16 } : undefined
    }
    ready(n: number) {
      return this.done.has(n)
    }
    nearest(n: number) {
      for (let d = 0; d < this.count; d++) for (const i of [n - d, n + d]) if (this.get(i)) return { n: i, picture: this.get(i) }
      return null
    }
    get decoded() {
      return this.done.size
    }
    dispose() {}
  }
  return { ...(await original<typeof import('@/invite/frameWindow')>()), FrameWindow: FakeWindow }
})

// Pictures the loading screen already fetched (frames.ts loadFrame), decoded: by address.
const preloaded = vi.hoisted(() => new Set<string>())
vi.mock('@/invite/frames', async (original) => {
  const real = await original<typeof import('@/invite/frames')>()
  return {
    ...real,
    loadFrame: (url: string) => (preloaded.has(url) ? Promise.resolve(true) : real.loadFrame(url)),
    keptFrame: (url: string) => (preloaded.has(url) ? { url: 'preloaded' + url, complete: true, naturalWidth: 9, naturalHeight: 16 } : real.keptFrame(url)),
  }
})

const opening = (extra: Partial<InviteOpening> = {}): InviteOpening => ({
  id: 1, name: 'Curtain', playback: 'autoplay', fps: 10, scroll_screens: 3, frame_count: 5, width: 9, height: 16,
  frames_url: '/f{n}.webp', background: null, left: null, right: null, ...extra,
})
const loop = { frames_url: '/idle-f{n}.webp', count: 4, durations: [100, 100, 100, 100], loops: 0, smooth: false }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {}, clearRect() {} })) as never
  // Laid out, as on a page (jsdom gives everything no size): the loop plays only while the intro shows.
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 })
})
afterEach(() => {
  vi.useRealTimers()
  preloaded.clear()
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

const labels = inviteLabels('en', 'classic')
async function mountWith(o: InviteOpening) {
  const wrapper = mount(InviteSequence, { props: { opening: o, mode: 'idle', labels } })
  await flushPromises()
  vi.advanceTimersByTime(20) // a screen refresh: the first frame is painted
  const canvas = () => wrapper.get('canvas').element as HTMLCanvasElement
  return { wrapper, canvas }
}

describe('InviteSequence idle loop', () => {
  it('loops on the first screen, then runs back to its start before the frames play', async () => {
    const { wrapper, canvas } = await mountWith(opening({ idle_frames: loop }))
    expect(canvas().dataset.idle).toBe('0')
    vi.advanceTimersByTime(250)
    expect(canvas().dataset.idle).toBe('2')
    vi.advanceTimersByTime(200) // past its last frame: round again
    expect(canvas().dataset.idle).toBe('0')
    vi.advanceTimersByTime(320)
    expect(canvas().dataset.idle).toBe('3')

    // A tap: the frames wait for the loop to run back to its frame 0, then play.
    await wrapper.setProps({ mode: 'opening' })
    vi.advanceTimersByTime(40)
    expect(Number(canvas().dataset.idle)).toBeGreaterThan(0)
    expect(canvas().dataset.frame ?? '0').toBe('0')
    vi.advanceTimersByTime(200) // 3 frames of 100 ms, run back 3× as fast
    expect(canvas().dataset.idle).toBeUndefined()
    vi.advanceTimersByTime(250)
    expect(Number(canvas().dataset.frame)).toBeGreaterThan(0)
  })

  it('plays again once back at the start', async () => {
    const { wrapper, canvas } = await mountWith(opening({ idle_frames: loop }))
    await wrapper.setProps({ mode: 'opening' })
    vi.advanceTimersByTime(3000)
    // The close button: the frames play back to the first, then it waits on the first screen again.
    await wrapper.setProps({ mode: 'closing' })
    await flushPromises()
    for (let i = 0; i < 40 && !wrapper.emitted('closed'); i++) {
      vi.advanceTimersByTime(100)
      await flushPromises()
    }
    expect(wrapper.emitted('closed')).toHaveLength(1)
    await wrapper.setProps({ mode: 'idle' })
    expect(canvas().dataset.idle).toBeUndefined()
    vi.advanceTimersByTime(650)
    expect(canvas().dataset.idle).toBe('0')
  })

  it("doesn't play while the intro is hidden (the invitation open over it)", async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 0 })
    const { canvas } = await mountWith(opening({ idle_frames: loop }))
    vi.advanceTimersByTime(1000)
    expect(canvas().dataset.idle).toBeUndefined()
  })

  it('without a loop, the first screen is the first frame, as before', async () => {
    const { wrapper, canvas } = await mountWith(opening())
    expect(canvas().dataset.idle).toBeUndefined()
    expect(canvas().dataset.frame).toBe('0')
    await wrapper.setProps({ mode: 'opening' })
    vi.advanceTimersByTime(250)
    expect(Number(canvas().dataset.frame)).toBeGreaterThan(0)
  })
})

describe('InviteSequence painting', () => {
  it('paints once per screen refresh, however many scroll events, and not again for the frame showing', async () => {
    const drawn: string[] = []
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (img: { url: string }) => drawn.push(img.url), clearRect() {} })) as never
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 3200 })
    const { wrapper } = await mountWith(opening({ playback: 'scroll' }))
    const scroller = wrapper.get('.scroller').element as HTMLElement
    drawn.length = 0
    for (const top of [600, 1200, 1800]) {
      scroller.scrollTop = top
      await wrapper.get('.scroller').trigger('scroll')
    }
    expect(drawn).toEqual([]) // not yet: at the next refresh
    vi.advanceTimersByTime(20)
    expect(drawn).toEqual(['/f3.webp']) // once, the frame at the last scroll (1800 of 2400: 3 of 0–4)
    await wrapper.get('.scroller').trigger('scroll') // the same place
    vi.advanceTimersByTime(20)
    expect(drawn).toEqual(['/f3.webp'])
    delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
  })
})

describe('InviteSequence back on the page', () => {
  it('paints the frame showing again and decodes the frames again when the page comes back after being hidden', async () => {
    const drawn: string[] = []
    let mine: HTMLCanvasElement | null = null // (earlier tests' animations are still mounted)
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
      return { drawImage: (img: { url: string }) => this === mine && drawn.push(img.url), clearRect() {} }
    } as never
    redecoded.length = 0
    const { wrapper, canvas } = await mountWith(opening({ frames_url: '/back/f{n}.webp' }))
    mine = canvas()
    let state = 'hidden'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(drawn).toEqual([]) // hidden: nothing
    state = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(drawn).toEqual(['/back/f0.webp'])
    expect(redecoded).toContain('/back/f{n}.webp')
    wrapper.unmount()
    state = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    state = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(redecoded.filter((t) => t === '/back/f{n}.webp')).toHaveLength(1) // no longer listening
    delete (document as { visibilityState?: string }).visibilityState
  })
})

describe('InviteSequence versions', () => {
  it('draws another version of the animation at once when its frames are already on the page', async () => {
    const drawn: string[] = []
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (img: { url: string }) => drawn.push(img.url), clearRect() {} })) as never
    const { wrapper, canvas } = await mountWith(opening())
    expect(drawn.at(-1)).toBe('/f0.webp')
    for (let n = 0; n < 5; n++) cached.add(`/desktop-f${n}.webp`)
    await wrapper.setProps({ opening: opening({ frames_url: '/desktop-f{n}.webp' }) })
    expect(drawn.at(-1)).toBe('/desktop-f0.webp')
    expect(canvas().dataset.frame).toBe('0')
    cached.clear()
  })
})

describe('InviteSequence fit', () => {
  // The canvas: 1 × 800 here (jsdom lays out no width); the frames 9 × 16.
  const placed = async (extra: Partial<InviteOpening>) => {
    const calls: number[][] = []
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (_img: unknown, ...at: number[]) => calls.push(at), clearRect() {} })) as never
    const { wrapper } = await mountWith(opening(extra))
    wrapper.unmount()
    return calls.at(-1)
  }

  it('fills the canvas and crops what is past its shape, as before', async () => {
    expect(await placed({})).toEqual([-224.5, 0, 450, 800]) // 50× (its height), centred
  })

  it('stretches the frames to its corners when the animation says so', async () => {
    expect(await placed({ fit: 'stretch' })).toEqual([0, 0, 1, 800])
  })
})

describe('InviteSequence first frame', () => {
  it('shows the first frame the loading screen fetched at once, not a black canvas, until its own copy is ready', () => {
    preloaded.add('/f0.webp')
    const drawn: string[] = []
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (img: { url: string }) => drawn.push(img.url), clearRect() {} })) as never
    const wrapper = mount(InviteSequence, { props: { opening: opening(), mode: 'idle', labels } })
    expect(drawn).toEqual(['preloaded/f0.webp']) // on the canvas as it appears (its frames not in yet)
    wrapper.unmount()
  })

  it('paints nothing extra when its frames are ready first', async () => {
    const drawn: string[] = []
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (img: { url: string }) => drawn.push(img.url), clearRect() {} })) as never
    await mountWith(opening())
    expect(drawn).toEqual(['/f0.webp']) // (nothing preloaded: the frames' own first frame only)
  })
})

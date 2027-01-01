import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteDecor from '@/components/invite/InviteDecor.vue'

// jsdom loads no pictures and draws nothing: the poster "loads" at once, and every frame is ready a moment after
// the frames are made (but those listed in `broken`, which can't be loaded). What each player keeps is noted.
const broken = vi.hoisted(() => new Set<string>())
const redecoded = vi.hoisted(() => [] as string[])
const kept = vi.hoisted(() => [] as number[][])
const made = vi.hoisted(() => [] as { priority?: number; played?: boolean }[]) // each one's options, its priority kept up to date
// on: its frames are still downloading (loaded false), `run` of them downloaded from frame 0 (a number, or a
// function of the time, to have them arrive at some speed).
const downloading = vi.hoisted(() => ({ on: false, run: 0 as number | (() => number) }))
vi.mock('@/invite/frames', async (original) => ({
  ...(await original<typeof import('@/invite/frames')>()),
  loadFrame: () => Promise.resolve(true),
  keptFrame: (url: string) => ({ url, naturalWidth: 9, naturalHeight: 16, complete: true }),
}))
vi.mock('@/invite/frameWindow', async (original) => {
  class FakeWindow {
    private done = new Set<number>()
    private count: number
    private options: { priority?: number; played?: boolean }
    constructor(
      private template: string,
      count: number,
      _size: number,
      onReady: (n: number) => void,
      options: { priority?: number; played?: boolean } = {},
    ) {
      this.options = options
      this.count = count
      made.push(options)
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
    set priority(priority: number) {
      this.options.priority = priority
    }
    keep(frames: number[]) {
      kept.push(frames)
    }
    redecode() {
      redecoded.push(this.template)
    }
    get(n: number) {
      return this.done.has(n) && !broken.has(this.url(n)) ? { url: this.url(n), width: 9, height: 16 } : undefined
    }
    ready(n: number) {
      return this.done.has(n)
    }
    get loaded() {
      return !downloading.on && this.done.size === this.count
    }
    get downloadedRun() {
      if (!downloading.on) return this.count
      return typeof downloading.run === 'function' ? downloading.run() : downloading.run
    }
    dispose() {}
  }
  return { ...(await original<typeof import('@/invite/frameWindow')>()), FrameWindow: FakeWindow }
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {}, clearRect() {} })) as never
})
afterEach(() => {
  vi.useRealTimers()
  broken.clear()
  downloading.on = false
  downloading.run = 0
  kept.length = 0
  made.length = 0
})

const frames = (durations: number[]) => ({ frames_url: '/d-f{n}.webp', count: durations.length, durations, loops: 0, smooth: false })
async function play(durations: number[]) {
  const wrapper = mount(InviteDecor, { props: { frames: frames(durations), poster: null, playing: true } })
  await flushPromises()
  const frame = () => wrapper.get('canvas').attributes('data-frame')
  return { wrapper, frame }
}

const advance = async (ms: number) => {
  vi.advanceTimersByTime(ms)
  await flushPromises()
}

describe('InviteDecor', () => {
  it('draws the frame showing again and decodes its frames again when the page comes back after being hidden', async () => {
    const drawn: string[] = []
    let mine: HTMLCanvasElement | null = null
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
      return { drawImage: (img: { url: string }) => this === mine && drawn.push(img.url), clearRect() {} }
    } as never
    const { wrapper, frame } = await play([100, 100, 100, 100])
    mine = wrapper.get('canvas').element as HTMLCanvasElement
    await advance(150)
    expect(frame()).toBe('1')
    drawn.length = 0
    let state = 'hidden'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
    state = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    expect(drawn).toEqual(['/d-f1.webp'])
    expect(redecoded).toEqual(['/d-f{n}.webp'])
    wrapper.unmount()
    delete (document as { visibilityState?: string }).visibilityState
  })

  it('downloads after the intro until it plays, and keeps only the frames it plays next decoded', async () => {
    const { LATER, NOW } = await import('@/invite/frameWindow')
    const wrapper = mount(InviteDecor, { props: { frames: frames(Array(12).fill(100)), poster: null, playing: false } })
    await flushPromises()
    expect(made).toEqual([{ priority: LATER, played: true }]) // the intro still shows
    await wrapper.setProps({ playing: true }) // the invitation is open: it shows
    expect(made).toEqual([{ priority: NOW, played: true }])
    const frame = () => wrapper.get('canvas').attributes('data-frame')
    await advance(250)
    expect(frame()).toBe('2')
    expect(kept.at(-1)?.slice(0, 3)).toEqual([2, 3, 4]) // from the frame showing on
    expect(kept.at(-1)!.length).toBeLessThan(12)
  })


  it('begins before they have all downloaded when they arrive fast enough to stay ahead of it', async () => {
    downloading.on = true
    const began = performance.now()
    downloading.run = () => Math.min(40, Math.floor((performance.now() - began) / 20)) // one every 20 ms; it plays one every 100
    const { frame } = await play(Array(40).fill(100))
    await advance(1000)
    expect(Number(frame())).toBeGreaterThan(0) // on its way, without waiting for all 40
  })

  it('holds frame 0 while its frames arrive too slowly to play through, then plays from the start', async () => {
    downloading.on = true
    const { frame } = await play([100, 100, 100, 100])
    await advance(1000)
    expect(frame()).toBe('0') // not stopping and starting as they come in
    downloading.on = false // all there
    await advance(50)
    expect(frame()).toBe('0') // its clock starts now: frame 0 its full length
    await advance(100)
    expect(frame()).toBe('1')
    await advance(100)
    expect(frame()).toBe('2')
  })

  it('plays a frame longer than a second, and on past it', async () => {
    const { frame } = await play([100, 1500, 100])
    await advance(150)
    expect(frame()).toBe('1')
    await advance(1500)
    expect(frame()).toBe('2')
  })

  it('passes over a frame that fails to load', async () => {
    broken.add('/d-f1.webp')
    const { frame } = await play([100, 100, 100])
    await advance(150)
    expect(frame()).toBe('0') // frame 1's time: frame 0 stays
    await advance(100)
    expect(frame()).toBe('2')
  })
})

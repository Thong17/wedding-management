import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteSequence from '@/components/invite/InviteSequence.vue'
import type { InviteOpening } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

// jsdom loads no pictures and draws nothing: every frame "loads" at once, and drawing is counted. Frames in
// `cached` are already on the page (loaded before).
const cached = vi.hoisted(() => new Set<string>())
vi.mock('@/invite/frames', async (original) => ({
  ...(await original<typeof import('@/invite/frames')>()),
  loadFrame: () => Promise.resolve(true),
  keptFrame: (url: string) => ({ url, naturalWidth: 9, naturalHeight: 16, complete: cached.has(url) }),
}))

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
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

const labels = inviteLabels('en', 'classic')
async function mountWith(o: InviteOpening) {
  const wrapper = mount(InviteSequence, { props: { opening: o, mode: 'idle', labels } })
  await flushPromises()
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

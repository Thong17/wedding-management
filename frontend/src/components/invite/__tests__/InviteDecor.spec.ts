import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteDecor from '@/components/invite/InviteDecor.vue'

// jsdom loads no pictures and draws nothing: every frame "loads" at once (but those listed in `broken`).
const broken = new Set<string>()
vi.mock('@/invite/frames', async (original) => ({
  ...(await original<typeof import('@/invite/frames')>()),
  loadFrame: (url: string) => Promise.resolve(!broken.has(url)),
  keptFrame: (url: string) => ({ url, naturalWidth: 9, naturalHeight: 16, complete: true }),
}))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {}, clearRect() {} })) as never
})
afterEach(() => {
  vi.useRealTimers()
  broken.clear()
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

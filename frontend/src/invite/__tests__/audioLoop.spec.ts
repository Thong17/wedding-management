import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InviteAudio, SHORT_SONG, type SoundSettings } from '@/invite/audio'

// A small stand-in for the browser's audio engine (jsdom has none): enough for the music's nodes.
const param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() })
const node = () => ({ connect: vi.fn((to: unknown) => to), disconnect: vi.fn() })
type Source = ReturnType<typeof node> & { buffer: unknown; loop: boolean; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }
let sources: Source[]
let decoded: { duration: number }
class FakeContext {
  currentTime = 0
  state = 'running'
  destination = node()
  createGain = () => ({ ...node(), gain: param() })
  createDelay = () => ({ ...node(), delayTime: param() })
  createBiquadFilter = () => ({ ...node(), type: '', frequency: param() })
  createMediaElementSource = () => node()
  createBuffer = () => ({})
  createBufferSource = () => {
    const source: Source = { ...node(), buffer: null, loop: false, start: vi.fn(), stop: vi.fn() }
    sources.push(source)
    return source
  }
  decodeAudioData = (_data: ArrayBuffer, ok: (b: unknown) => void) => ok(decoded)
  resume = () => Promise.resolve()
  suspend = () => Promise.resolve()
  close = () => Promise.resolve()
  addEventListener = () => undefined
}

const song = (url: string): SoundSettings => ({ music: 'upload', songUrl: url, volume: 60, openSound: false })
let play: ReturnType<typeof vi.fn>
let pause: ReturnType<typeof vi.fn>
let fetched: ReturnType<typeof vi.fn>
beforeEach(() => {
  sources = []
  decoded = { duration: 28.6 }
  vi.stubGlobal('AudioContext', FakeContext)
  fetched = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(8) }))
  vi.stubGlobal('fetch', fetched)
  play = vi.fn(() => Promise.resolve())
  pause = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as never)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause as never)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Start the music, then the song's element reports its length while playing at `at` seconds. */
function playing(settings: SoundSettings, duration: number, at = 10) {
  const audio = new InviteAudio(settings)
  audio.unlock()
  audio.startMusic()
  const element = [...play.mock.contexts].reverse().find((m) => (m as HTMLAudioElement).src?.includes('song')) as HTMLAudioElement
  Object.defineProperty(element, 'duration', { value: duration, configurable: true })
  Object.defineProperty(element, 'currentTime', { value: at, configurable: true, writable: true })
  Object.defineProperty(element, 'paused', { value: false, configurable: true })
  element.dispatchEvent(new Event('loadedmetadata'))
  return { audio, element }
}
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

describe('InviteAudio: a short song looped by the page (an iPhone repeats the end of a looping <audio>)', () => {
  it('takes over from the element at the same point, as a sample-exact loop, then stops the element', async () => {
    const { audio, element } = playing(song('/media/invites/12/song.wav'), 28.6)
    await settle()
    expect(fetched).toHaveBeenCalledWith('/media/invites/12/song.wav', expect.anything())
    const loop = sources.find((s) => s.buffer === decoded)!
    expect(loop.loop).toBe(true)
    expect(loop.start).toHaveBeenCalledWith(0, 10) // on from where the element was
    expect(pause.mock.contexts).not.toContain(element) // still crossfading
    await settle(500)
    expect(pause.mock.contexts).toContain(element)
    audio.dispose()
  })

  it('pauses and resumes the loop where it was, without the element again', async () => {
    const { audio, element } = playing(song('/media/song.mp3'), SHORT_SONG)
    await settle()
    const first = sources.find((s) => s.buffer === decoded)!
    audio.stopMusic()
    await settle(700)
    expect(first.stop).toHaveBeenCalled()
    const plays = play.mock.contexts.filter((m) => m === element).length
    audio.startMusic()
    const loops = sources.filter((s) => s.buffer === decoded)
    const again = loops[loops.length - 1]!
    expect(again).not.toBe(first)
    expect(again.start).toHaveBeenCalledWith(0, 10)
    audio.unlock() // a later tap: the element stays done with
    expect(play.mock.contexts.filter((m) => m === element).length).toBe(plays)
    audio.dispose()
  })

  it('cancels the download when the invitation closes or another song is chosen before it is done', async () => {
    const signals: AbortSignal[] = []
    fetched.mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      signals.push(init!.signal!)
      return new Promise(() => undefined) // still downloading
    })
    const closed = playing(song('/media/song.wav'), 30)
    await settle()
    expect(signals[0]!.aborted).toBe(false)
    closed.audio.dispose()
    expect(signals[0]!.aborted).toBe(true)

    const changed = playing(song('/media/song.wav'), 30)
    await settle()
    changed.audio.update(song('/media/other.wav'))
    expect(signals[1]!.aborted).toBe(true)
    changed.audio.dispose()
  })

  it('leaves a longer song, one from another site, or one it cannot decode to the element, as before', async () => {
    const long = playing(song('/media/song.mp3'), SHORT_SONG + 1)
    await settle()
    expect(fetched).not.toHaveBeenCalled()
    expect(long.element.loop).toBe(true)
    long.audio.dispose()

    const other = playing(song('https://cdn.example.com/song.mp3'), 30)
    await settle()
    expect(fetched).not.toHaveBeenCalled()
    other.audio.dispose()

    fetched.mockImplementation(async () => {
      throw new Error('offline')
    })
    const failed = playing(song('/media/song.wav'), 30)
    await settle(500)
    expect(sources.some((s) => s.buffer === decoded)).toBe(false)
    expect(pause.mock.contexts).not.toContain(failed.element)
    failed.audio.dispose()
  })
})

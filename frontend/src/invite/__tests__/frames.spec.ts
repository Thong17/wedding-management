import { describe, expect, it } from 'vitest'
import { eachLimited, fitWithin, frameAt, frameUrl, hasTransparency, lastFrame, framesInOrder, naturalCompare } from '@/invite/frames'

describe('opening animation frames', () => {
  it('puts exported frames in reading order', () => {
    expect(naturalCompare('Curtain open animation00086400.png', 'Curtain open animation00086401.png')).toBeLessThan(0)
    expect(naturalCompare('frame2.png', 'frame10.png')).toBeLessThan(0)
    const files = ['f10.png', 'notes.txt', 'f2.png', 'f1.png'].map((name) => ({ name, type: name.endsWith('.png') ? 'image/png' : 'text/plain' }))
    expect(framesInOrder(files).map((f) => f.name)).toEqual(['f1.png', 'f2.png', 'f10.png'])
  })

  it('shows the first frame at the start and the last at the end', () => {
    expect(frameAt(0, 121)).toBe(0)
    expect(frameAt(-0.2, 121)).toBe(0)
    expect(frameAt(Number.NaN, 121)).toBe(0)
    expect(frameAt(0.5, 121)).toBe(60)
    expect(frameAt(1, 121)).toBe(120)
    expect(frameAt(1.4, 121)).toBe(120)
    expect(frameAt(0.7, 1)).toBe(0)
  })

  it('fills in a frame number and shrinks only large pictures', () => {
    expect(frameUrl('https://x/media/openings/ab/f{n}.webp', 7)).toBe('https://x/media/openings/ab/f7.webp')
    expect(fitWithin(1080, 1920)).toEqual({ width: 720, height: 1280 })
    expect(fitWithin(600, 400)).toEqual({ width: 600, height: 400 })
  })

  it('runs a few uploads at a time and stops at the first failure', async () => {
    let running = 0
    let most = 0
    const done: number[] = []
    await eachLimited(10, 4, async (n) => {
      most = Math.max(most, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      done.push(n)
    })
    expect(most).toBe(4)
    expect(done.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    const started: number[] = []
    await expect(
      eachLimited(10, 2, async (n) => {
        started.push(n)
        if (n === 1) throw new Error('offline')
      }),
    ).rejects.toThrow('offline')
    expect(started.length).toBeLessThan(10)
  })
})

describe('lastFrame', () => {
  it('is the last frame of the sequence', () => {
    expect(lastFrame({ frames_url: '/media/openings/x/f{n}.webp', frame_count: 121 })).toBe('/media/openings/x/f120.webp')
    expect(lastFrame({ frames_url: null, frame_count: 0 })).toBeNull()
  })
})

describe('hasTransparency', () => {
  const pixels = (alphas: number[]) => new Uint8ClampedArray(alphas.flatMap((a) => [0, 0, 0, a, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]))
  it('finds see-through parts', () => {
    expect(hasTransparency(pixels([255, 255, 0]))).toBe(true)
    expect(hasTransparency(pixels([255, 255, 255]))).toBe(false)
  })
})

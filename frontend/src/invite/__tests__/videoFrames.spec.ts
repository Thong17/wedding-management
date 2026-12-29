import { describe, expect, it } from 'vitest'
import { isVideo, videoFrameCount, videoFrameTime } from '@/invite/videoFrames'

describe('video frames', () => {
  it('takes an MP4 (and a MOV or WebM) by its type or its name, not pictures', () => {
    expect(isVideo({ name: 'intro.mp4', type: 'video/mp4' })).toBe(true)
    expect(isVideo({ name: 'INTRO.MP4', type: '' })).toBe(true) // some systems give no type
    expect(isVideo({ name: 'clip.mov', type: 'video/quicktime' })).toBe(true)
    expect(isVideo({ name: 'frame0001.png', type: 'image/png' })).toBe(false)
    expect(isVideo({ name: '.DS_Store', type: '' })).toBe(false)
  })

  it('makes as many frames as the video lasts at the animation speed, at least one', () => {
    expect(videoFrameCount(4, 30)).toBe(120)
    expect(videoFrameCount(4.02, 30)).toBe(121)
    expect(videoFrameCount(0.01, 30)).toBe(1)
  })

  it('takes each frame in the middle of its moment, never past the end', () => {
    expect(videoFrameTime(0, 30, 4)).toBeCloseTo(1 / 60)
    expect(videoFrameTime(10, 30, 4)).toBeCloseTo(10.5 / 30)
    expect(videoFrameTime(119, 30, 3.99)).toBeLessThan(3.99)
  })
})

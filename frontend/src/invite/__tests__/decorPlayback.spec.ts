import { describe, expect, it } from 'vitest'
import { REWIND_MAX_MS, cycleLength, frameOfStep, lastStep, rewindFrame, rewindLength } from '../decorPlayback'

const frames = (count: number, smooth: boolean, steps: number) => Array.from({ length: steps }, (_, k) => frameOfStep(k, count, smooth))

describe('decoration playback', () => {
  it('plays the frames in order, again and again', () => {
    expect(cycleLength(4, false)).toBe(4)
    expect(frames(4, false, 9)).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0])
  })

  it('smooth: forward then back, without doubling the ends', () => {
    expect(cycleLength(4, true)).toBe(6)
    expect(frames(4, true, 13)).toEqual([0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1, 0])
    expect(frames(2, true, 4)).toEqual([0, 1, 0, 1])
  })

  it('a finite play ends on its last frame, or smooth back on the first', () => {
    expect(lastStep(4, 0, false)).toBe(Infinity)
    expect(frameOfStep(lastStep(4, 2, false), 4, false)).toBe(3)
    expect(lastStep(4, 2, false)).toBe(7)
    expect(lastStep(4, 1, true)).toBe(6)
    expect(frameOfStep(lastStep(4, 1, true), 4, true)).toBe(0)
    expect(frames(2, true, lastStep(2, 2, true) + 1)).toEqual([0, 1, 0, 1, 0]) // 2 frames, smooth: back on 0 too
  })

  it('rewinds quickly to frame 0, never longer than the intro takes to come back', () => {
    const durations = new Array(48).fill(40)
    expect(rewindLength(0, durations)).toBe(0)
    expect(rewindLength(3, durations)).toBe(40) // 3 frames of 40 ms, 3× as fast
    expect(rewindLength(47, durations)).toBe(REWIND_MAX_MS)
    expect(rewindFrame(30, 0, 400)).toBe(30)
    expect(rewindFrame(30, 200, 400)).toBe(15)
    expect(rewindFrame(30, 400, 400)).toBe(0)
    expect(rewindFrame(5, 10, 0)).toBe(0)
  })
})

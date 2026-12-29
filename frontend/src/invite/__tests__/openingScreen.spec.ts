import { describe, expect, it } from 'vitest'
import type { InviteOpening } from '@/invite/config'
import { forScreen, pickScreen, screensOf } from '@/invite/openingScreen'

const version = (width: number, height: number, extra: object = {}) => ({
  frame_count: 4, width, height, frames_url: `/v${width}-f{n}.webp`, background: null, left: null, right: null, idle: null,
  idle_frames: null, background_frames: null, left_frames: null, right_frames: null, ...extra,
})
const opening = (screens?: InviteOpening['screens']): InviteOpening => ({
  id: 1, name: 'Curtain', playback: 'scroll', fps: 30, scroll_screens: 3, frame_count: 2, width: 720, height: 1560,
  frames_url: '/f{n}.webp', background: '/bg.webp', left: '/l.webp', right: null,
  left_motion: { enter: 'slide', exit: 'fade' }, screens,
})

describe('opening animation versions', () => {
  const all = opening({ tablet: version(1536, 2048), desktop: version(1920, 1080) })

  it('gives each screen the version nearest its shape', () => {
    expect(pickScreen(all, 390, 844)).toBe('phone')
    expect(pickScreen(all, 820, 1180)).toBe('tablet')
    expect(pickScreen(all, 1440, 900)).toBe('desktop')
    expect(pickScreen(all, 1180, 820)).toBe('desktop') // a tablet held sideways
    expect(pickScreen(all, 0, 0)).toBe('phone') // not measured yet
  })

  it('falls back to the nearest version there is', () => {
    const tabletOnly = opening({ tablet: version(1536, 2048) })
    expect(pickScreen(tabletOnly, 1440, 900)).toBe('tablet')
    expect(pickScreen(opening(), 1440, 900)).toBe('phone')
    // A version whose frames aren't finished doesn't count.
    expect(pickScreen(opening({ desktop: { ...version(1920, 1080), frames_url: null } }), 1440, 900)).toBe('phone')
    expect(screensOf(all).map((s) => s.screen)).toEqual(['phone', 'tablet', 'desktop'])
  })

  it("plays a version's own frames and end scene, with the animation's settings and motion", () => {
    const desktop = forScreen(all, 'desktop')
    expect(desktop.frames_url).toBe('/v1920-f{n}.webp')
    expect([desktop.width, desktop.height, desktop.frame_count]).toEqual([1920, 1080, 4])
    expect(desktop.background).toBeNull() // its own: none, not the phone's
    expect(desktop.left).toBeNull()
    expect(desktop.left_motion).toEqual({ enter: 'slide', exit: 'fade' })
    expect(desktop.playback).toBe('scroll')
    expect(forScreen(all, 'phone')).toBe(all)
    expect(forScreen(opening(), 'tablet').frames_url).toBe('/f{n}.webp')
  })
})

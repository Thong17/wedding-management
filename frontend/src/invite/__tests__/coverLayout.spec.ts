import { describe, expect, it } from 'vitest'
import { defaultConfig } from '@/invite/config'
import { coverLayout, coverScreen, hasOwnLayout, resetCoverLayout, setCoverValue } from '@/invite/coverLayout'

describe('the cover laid out per screen shape', () => {
  it('picks the screen nearest in shape', () => {
    expect(coverScreen(390, 844)).toBe('phone')
    expect(coverScreen(412, 732)).toBe('phone')
    expect(coverScreen(820, 1180)).toBe('tablet')
    expect(coverScreen(1440, 900)).toBe('desktop')
    expect(coverScreen(1743, 911)).toBe('desktop')
    expect(coverScreen(0, 0)).toBe('phone') // not measured yet
  })

  it("follows the cover's own fields until a screen has its own, then that, on any screen (the phone too)", () => {
    const config = defaultConfig()
    Object.assign(config.animation, { cover_names_y_en: 5, cover_desc_at_en: 30, cover_desc_width_en: 70, cover_desc_px_en: 20, cover_hint_y_km: -3 })
    config.design.cover_title_size_en = 120
    for (const screen of ['phone', 'tablet', 'desktop'] as const) {
      const l = coverLayout(config, screen, 'en')
      expect([l.names.y, l.title.size, l.desc.y, l.desc.width, l.desc.size, l.emblem.size, l.hint.size]).toEqual([5, 120, 30, 70, 20, 100, 100])
    }
    expect(coverLayout(config, 'phone', 'km').hint.y).toBe(-3) // each language its own
    config.animation.cover_screens = { desktop: { en: { names: { y: -8 }, desc: { width: 40 } } }, phone: { en: { emblem: { size: 150 } } } }
    const desktop = coverLayout(config, 'desktop', 'en')
    expect([desktop.names.y, desktop.desc.width, desktop.desc.y, desktop.title.size, desktop.emblem.size]).toEqual([-8, 40, 30, 120, 100])
    expect(coverLayout(config, 'phone', 'en').emblem.size).toBe(150)
    expect(coverLayout(config, 'tablet', 'en').names.y).toBe(5)
    expect(coverLayout(config, 'desktop', 'km').names.y).toBe(0)
  })

  it("writes only the screen's own layout, rounded and kept in range, never the cover's fields", () => {
    const config = defaultConfig()
    const before = JSON.stringify({ ...config.design, ...config.animation, cover_screens: undefined })
    setCoverValue(config, 'desktop', 'km', 'names', 'y', 12.6)
    setCoverValue(config, 'desktop', 'km', 'desc', 'width', 10)
    setCoverValue(config, 'phone', 'km', 'title', 'size', 999)
    setCoverValue(config, 'phone', 'km', 'title', 'width', 50) // the heading has no width
    expect(config.animation.cover_screens).toEqual({ desktop: { km: { names: { y: 13 }, desc: { width: 30 } } }, phone: { km: { title: { size: 160 } } } })
    expect(JSON.stringify({ ...config.design, ...config.animation, cover_screens: undefined })).toBe(before)
    expect(hasOwnLayout(config, 'desktop', 'km')).toBe(true)
    expect(hasOwnLayout(config, 'desktop', 'km', 'title')).toBe(false)

    resetCoverLayout(config, 'desktop', 'km', 'names') // one item
    expect(config.animation.cover_screens.desktop).toEqual({ km: { desc: { width: 30 } } })
    resetCoverLayout(config, 'desktop', 'km') // the whole screen
    expect(config.animation.cover_screens).toEqual({ phone: { km: { title: { size: 160 } } } })
    resetCoverLayout(config, 'tablet', 'en') // nothing there: nothing changes
    expect(hasOwnLayout(config, 'desktop', 'km')).toBe(false)
  })
})

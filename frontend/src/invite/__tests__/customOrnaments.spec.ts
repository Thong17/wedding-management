import { describe, expect, it, vi } from 'vitest'
import { defaultConfig } from '../config'
import { customOrnamentLook, maskUrl, pictureSvg, readDrawing } from '../customOrnaments'

const CORNER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 24"><rect width="48" height="24" fill="#fff"/><path d="M2 14h7"/></svg>'
const decode = (url: string) => decodeURIComponent(url.replace(/^url\("data:image\/svg\+xml,/, '').replace(/"\)$/, ''))

function design(over: Partial<ReturnType<typeof defaultConfig>['design']> = {}) {
  return { ...defaultConfig().design, ornate_style: 'khmer' as const, ...over }
}

describe('custom ornaments', () => {
  it('reads a drawing: its elements, viewBox and proportions', () => {
    const drawing = readDrawing(CORNER)!
    expect(drawing.viewBox).toEqual([0, 0, 48, 24])
    expect(drawing.ratio).toBe(2)
    expect(drawing.body).toContain('d="M2 14h7"')
    expect(readDrawing('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>')).toBeNull()
    expect(readDrawing('not svg')).toBeNull()
  })

  it('makes a gold mask where dark shows and white does not, mirrored for the other corners', () => {
    const drawing = readDrawing(CORNER)!
    const plain = decode(maskUrl(drawing))
    expect(plain).toContain('viewBox="0 0 48 24"')
    expect(plain).toContain('-0.2126 -0.7152 -0.0722 1 0') // alpha = alpha − luminance
    expect(plain).toContain('filter="url(#custom-ink)"')
    expect(plain).toContain('matrix(1 0 0 1 0 0)')
    expect(decode(maskUrl(drawing, true))).toContain('matrix(-1 0 0 1 48 0)')
    expect(decode(maskUrl(drawing, false, true))).toContain('matrix(1 0 0 -1 0 24)')
    expect(decode(maskUrl(drawing, true, true))).toContain('matrix(-1 0 0 -1 48 24)')
  })

  it('in Original colors, uses the drawings as they are (no gold filter)', () => {
    const look = customOrnamentLook(design({ ornate_variant: 'custom', ornate_tone: 'original', custom_top: 5 }), { '5': CORNER })
    expect(look.classes).toEqual(['frames-custom-original', 'frames-custom-top'])
    const top = decode(look.style['--custom-top'])
    expect(top).not.toContain('custom-ink')
    expect(top).toContain('fill="#fff"')
  })

  it('wraps a PNG in a drawing of its size, mirrored and filtered like any other', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const drawing = readDrawing(pictureSvg(png, 800, 400))!
    expect(drawing.viewBox).toEqual([0, 0, 800, 400])
    expect(drawing.body).toContain(`href="${png}"`)
    const mirrored = decode(maskUrl(drawing, true))
    expect(mirrored).toContain('matrix(-1 0 0 1 800 0)')
    expect(mirrored).toContain('filter="url(#custom-ink)"')
    expect(mirrored).toContain(png)
    expect(mirrored).toContain('-0.5315 -1.788 -0.1805 2.5 0') // a picture: more contrast, mid tones show
  })

  it('gives a large drawing (a picture) to CSS as one blob: URL per drawing, not a huge data: URL', () => {
    const made: Blob[] = []
    const create = vi.fn((blob: Blob) => (made.push(blob), `blob:test/${made.length}`))
    const original = URL.createObjectURL
    URL.createObjectURL = create
    try {
      const drawing = readDrawing(pictureSvg(`data:image/png;base64,${'A'.repeat(40_000)}`, 800, 400))!
      expect(maskUrl(drawing)).toBe('url("blob:test/1")')
      expect(maskUrl(drawing, true)).toBe('url("blob:test/2")')
      expect(maskUrl(drawing)).toBe('url("blob:test/1")') // the same drawing again: the same URL
      expect(made.map((b) => b.type)).toEqual(['image/svg+xml', 'image/svg+xml'])
      expect(maskUrl(readDrawing(CORNER)!)).toMatch(/^url\("data:image\/svg\+xml,/) // small: still a data: URL
    } finally {
      URL.createObjectURL = original
    }
  })

  it('sets only the pieces uploaded, and nothing unless the design is Custom', () => {
    const ornaments = { '5': CORNER, '6': CORNER }
    const look = customOrnamentLook(design({ ornate_variant: 'custom', custom_corner: 5, custom_divider: 6 }), ornaments)
    expect(look.classes).toEqual(['frames-custom-corner', 'frames-custom-divider'])
    expect(Object.keys(look.style)).toEqual(['--custom-tl', '--custom-tr', '--custom-bl', '--custom-br', '--custom-corner-size', '--custom-corner-y', '--custom-divider', '--custom-divider-ratio'])
    expect(look.style['--custom-corner-size']).toBe('1')
    expect(customOrnamentLook(design({ ornate_variant: 'custom', custom_corner: 5, custom_corner_size: 150 }), ornaments).style['--custom-corner-size']).toBe('1.5')
    expect(customOrnamentLook(design({ ornate_variant: 'custom', custom_corner: 5, custom_corner_y: -8 }), ornaments).style['--custom-corner-y']).toBe('-0.08')
    expect(look.style['--custom-divider-ratio']).toBe('2')

    expect(customOrnamentLook(design({ ornate_variant: 'a', custom_corner: 5 }), ornaments)).toEqual({ classes: [], style: {} })
    // Custom picked under Khmer, then a style without designs: that style's own look.
    expect(customOrnamentLook(design({ ornate_style: 'royal', ornate_variant: 'custom', custom_corner: 5 }), ornaments)).toEqual({ classes: [], style: {} })
    // A drawing the invite doesn't have (or none at all) is skipped.
    expect(customOrnamentLook(design({ ornate_variant: 'custom', custom_top: 9 }), ornaments).classes).toEqual([])
    expect(customOrnamentLook(design({ ornate_variant: 'custom', custom_top: 5 }), undefined).classes).toEqual([])
  })

  it('mirrors the corner from the one it is drawn for', () => {
    const look = (from: 'tl' | 'tr' | 'bl' | 'br') =>
      customOrnamentLook(design({ ornate_variant: 'custom', custom_corner: 5, custom_corner_from: from }), { '5': CORNER }).style
    const flips = (from: 'tl' | 'tr' | 'bl' | 'br') =>
      (['--custom-tl', '--custom-tr', '--custom-bl', '--custom-br'] as const).map((v) => decode(look(from)[v]).match(/matrix\(([-\d]+) 0 0 ([-\d]+)/)!.slice(1).join(' '))
    expect(flips('tl')).toEqual(['1 1', '-1 1', '1 -1', '-1 -1'])
    expect(flips('br')).toEqual(['-1 -1', '1 -1', '-1 1', '1 1']) // drawn for bottom-right: kept there, turned for top-left
    expect(flips('tr')).toEqual(['-1 1', '1 1', '-1 -1', '1 -1'])
  })

  it('new designs have no custom drawings', () => {
    const { custom_corner, custom_top, custom_divider } = defaultConfig().design
    expect([custom_corner, custom_top, custom_divider]).toEqual([null, null, null])
  })
})

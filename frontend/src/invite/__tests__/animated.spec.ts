import { describe, expect, it } from 'vitest'
import { isAnimated } from '../animated'

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]
const be32 = (n: number) => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]
const pngChunk = (kind: string, length: number) => [...be32(length), ...[...kind].map((c) => c.charCodeAt(0)), ...new Array(length + 4).fill(0)]
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
// A GIF image: its descriptor (no local colours), code size 2, one 2-byte data block, the end of its data.
const GIF_IMAGE = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 0x01, 0]

describe('isAnimated', () => {
  it('tells an animated WebP from a still one', () => {
    const vp8x = (flags: number) => bytes('RIFF', le32(22), 'WEBP', 'VP8X', le32(10), [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(isAnimated(vp8x(0x02 | 0x10))).toBe(true) // animation and alpha
    expect(isAnimated(vp8x(0x10))).toBe(false) // alpha only
    expect(isAnimated(bytes('RIFF', le32(30), 'WEBP', 'VP8X', le32(10), new Array(10).fill(0), 'ANIM', le32(6), new Array(6).fill(0)))).toBe(true)
    expect(isAnimated(bytes('RIFF', le32(12), 'WEBP', 'VP8 ', le32(4), [0, 0, 0, 0]))).toBe(false)
  })

  it('tells an APNG from a still PNG', () => {
    expect(isAnimated(bytes(PNG_SIG, pngChunk('IHDR', 13), pngChunk('acTL', 8), pngChunk('IDAT', 4)))).toBe(true)
    expect(isAnimated(bytes(PNG_SIG, pngChunk('IHDR', 13), pngChunk('IDAT', 4), pngChunk('IEND', 0)))).toBe(false)
  })

  it('tells a GIF of several images from one of a single image', () => {
    const header = bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0])
    const gif = (images: number) => bytes([...header], ...new Array(images).fill(GIF_IMAGE), [0x3b])
    expect(isAnimated(gif(2))).toBe(true)
    expect(isAnimated(gif(1))).toBe(false)
  })

  it("isn't fooled by other files or cut-off ones", () => {
    expect(isAnimated(bytes('hello world'))).toBe(false)
    expect(isAnimated(bytes('RIFF'))).toBe(false)
  })
})

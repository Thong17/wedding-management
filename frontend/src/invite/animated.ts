/**
 * Animated pictures (animated WebP, APNG, GIF) for the end scene's layers: telling one from a still picture,
 * and taking it apart into its frames in the admin's browser (each converted like the intro's frames), so the
 * page can play them itself (InviteDecor).
 */
import { FRAME_QUALITY, canMakeWebp, fitWithin, hasTransparency } from './frames'

/** The most frames an animated decoration may have (the server's MAX_LAYER_FRAMES). */
export const MAX_LAYER_FRAMES = 240

const ascii = (b: Uint8Array, at: number, length: number) => String.fromCharCode(...b.subarray(at, at + length))

/** Whether the picture in `bytes` is an animation (more than one frame), from its own structure. */
export function isAnimated(bytes: Uint8Array): boolean {
  try {
    if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return webpAnimated(bytes)
    if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return pngAnimated(bytes)
    if (ascii(bytes, 0, 4) === 'GIF8') return gifFrames(bytes) > 1
  } catch {
    // cut short: not read as an animation
  }
  return false
}

function webpAnimated(b: Uint8Array): boolean {
  // VP8X (the extended format) has the animation flag; an animation also has an ANIM chunk.
  if (ascii(b, 12, 4) === 'VP8X' && (b[20]! & 0x02) !== 0) return true
  for (let i = 12; i + 8 <= b.length; ) {
    if (ascii(b, i, 4) === 'ANIM') return true
    const size = b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24)
    i += 8 + size + (size & 1)
  }
  return false
}

function pngAnimated(b: Uint8Array): boolean {
  // An APNG says so (acTL) before its image data.
  for (let i = 8; i + 8 <= b.length; ) {
    const length = ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
    const kind = ascii(b, i + 4, 4)
    if (kind === 'acTL') return true
    if (kind === 'IDAT' || kind === 'IEND') return false
    i += 12 + length
  }
  return false
}

/** How many images a GIF holds (stops counting at 2). */
function gifFrames(b: Uint8Array): number {
  const skipBlocks = (i: number) => {
    while (i < b.length && b[i] !== 0) i += b[i]! + 1
    return i + 1
  }
  let i = 13
  if (b[10]! & 0x80) i += 3 * (1 << ((b[10]! & 7) + 1)) // the global colour table
  let images = 0
  while (i < b.length && images < 2) {
    const block = b[i]
    if (block === 0x3b) break // the end
    if (block === 0x21) i = skipBlocks(i + 2) // an extension: its label, then its data
    else if (block === 0x2c) {
      images++
      const flags = b[i + 9]!
      i += 10
      if (flags & 0x80) i += 3 * (1 << ((flags & 7) + 1)) // a local colour table
      i = skipBlocks(i + 1) // the code size, then the image data
    } else break
  }
  return images
}

/** Whether this browser can take an animation apart (Chrome and Edge can; Safari and Firefox not yet). */
export const canExplode = (): boolean => typeof (globalThis as { ImageDecoder?: unknown }).ImageDecoder === 'function'

export interface ExplodedAnimation {
  frames: Blob[]
  /** Each frame's length in ms. */
  durations: number[]
  /** Whether frame 0 has see-through parts. */
  transparent: boolean
}

/** A frame shown for no time (or almost none) is shown for 100 ms, as browsers do. */
const frameLength = (microseconds: number | null | undefined) => {
  const ms = Math.round((microseconds ?? 0) / 1000)
  return ms <= 10 ? 100 : Math.min(10000, ms)
}

/**
 * Every frame of an animated picture, each drawn whole (as it shows at that moment), shrunk like the intro's
 * frames (fitWithin) and converted to WebP (PNG where the browser can't make WebP), transparency kept.
 * Throws "too many frames" past MAX_LAYER_FRAMES, "not animated" for a single frame. Needs canExplode().
 */
export async function explodeAnimation(file: Blob, onFrame?: (done: number, total: number) => void): Promise<ExplodedAnimation> {
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type })
  try {
    await decoder.tracks.ready // (the frame count is known only then, and complete once it has all arrived)
    await decoder.completed
    const total = decoder.tracks.selectedTrack?.frameCount ?? 0
    if (total > MAX_LAYER_FRAMES) throw new Error('too many frames')
    if (total < 2) throw new Error('not animated')
    const type = (await canMakeWebp()) ? 'image/webp' : 'image/png'
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const frames: Blob[] = []
    const durations: number[] = []
    let transparent = false
    for (let n = 0; n < total; n++) {
      const { image } = await decoder.decode({ frameIndex: n })
      if (n === 0) {
        const size = fitWithin(image.displayWidth, image.displayHeight)
        canvas.width = size.width
        canvas.height = size.height
        ctx.imageSmoothingQuality = 'high'
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      durations.push(frameLength(image.duration))
      image.close()
      if (n === 0) transparent = hasTransparency(ctx.getImageData(0, 0, canvas.width, canvas.height).data)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, FRAME_QUALITY))
      if (!blob) throw new Error('unreadable image')
      frames.push(blob)
      onFrame?.(n + 1, total)
    }
    canvas.width = canvas.height = 0
    return { frames, durations, transparent }
  } finally {
    decoder.close()
  }
}

/** A new name for one upload of a layer's frames (the server keeps them under it until finished). */
export function frameSetToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

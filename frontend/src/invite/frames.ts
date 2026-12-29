/**
 * Image sequences for the library's opening animations: putting exported frames in order, converting them in
 * the browser before upload (a 1080×1920 PNG of ~11 MB becomes a ~20–60 KB WebP), and finding the frame to show.
 */

/** The longest side frames and end-scene pictures are kept at (sharp on phones, small to download). */
export const FRAME_MAX_SIDE = 1280
export const FRAME_QUALITY = 0.75

/** File names in the order a person reads them: "frame2" before "frame10", "…00086400" before "…00086401". */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/** The picture files of a picked folder or selection, in frame order (other files, such as .DS_Store, left out). */
export function framesInOrder<T extends { name: string; type: string }>(files: Iterable<T>): T[] {
  return [...files].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type)).sort((a, b) => naturalCompare(a.name, b.name))
}

/** The frame to show at `progress` (0–1) through a sequence of `count` frames: the first at 0, the last at 1. */
export function frameAt(progress: number, count: number): number {
  if (count <= 1 || !(progress > 0)) return 0
  return Math.min(count - 1, Math.floor(progress * (count - 1) + 0.5))
}

/** Frames loaded on this page, by address: kept across players coming and going (the intro, the decorations). */
const FRAMES = new Map<string, HTMLImageElement>()
/** Each frame's one load, shared by every player on the page (two can show at once: the designer's side
 * preview and its full-screen Preview), each told when it is done (true if it loaded). */
const LOADS = new Map<string, Promise<boolean>>()
export function loadFrame(url: string): Promise<boolean> {
  let load = LOADS.get(url)
  if (!load) {
    const img = new Image()
    img.decoding = 'async'
    FRAMES.set(url, img)
    load = new Promise<boolean>((resolve) => {
      img.onload = () => (img.decode ? img.decode().then(() => resolve(true), () => resolve(true)) : resolve(true))
      img.onerror = () => resolve(false)
    })
    img.src = url
    LOADS.set(url, load)
  }
  return load
}
/** The picture for a frame already asked for (loadFrame), loaded or not. */
export const keptFrame = (url: string): HTMLImageElement | undefined => FRAMES.get(url)

/** Frame `n`'s address from the template the server gives ("…/f{n}.webp"). */
export function frameUrl(template: string, n: number): string {
  return template.replace('{n}', String(n))
}

/** The animation's last frame (where it stops): the end scene behind the invitation. */
export function lastFrame(opening: { frames_url: string | null; frame_count: number }): string | null {
  return opening.frames_url && opening.frame_count > 0 ? frameUrl(opening.frames_url, opening.frame_count - 1) : null
}

/** Whether a picture has see-through parts (any pixel less than opaque; every 4th pixel is looked at). */
export function hasTransparency(pixels: Uint8ClampedArray): boolean {
  for (let i = 3; i < pixels.length; i += 16) if (pixels[i] < 250) return true
  return false
}

/** The size a picture is kept at: its own, or shrunk so its longest side is `maxSide`. */
export function fitWithin(width: number, height: number, maxSide = FRAME_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

let webp: boolean | null = null
/** Whether this browser can make WebP pictures (Safari can't: it hands back a PNG instead). */
export async function canMakeWebp(): Promise<boolean> {
  if (webp == null) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.5))
    webp = blob?.type === 'image/webp'
  }
  return webp
}

/**
 * A frame or end-scene picture made ready to upload: shrunk to FRAME_MAX_SIDE and encoded as WebP, or where
 * the browser can't, JPEG (`alpha` false: frames are opaque) or PNG (`alpha`: decorations keep their
 * transparency). Decoded one at a time, so a folder of large frames never sits in memory together.
 * `as`: the format to use (every frame of a sequence the same as the first). `maxSide`: shrink to this instead.
 */
export async function convertPicture(
  file: Blob,
  { alpha = false, as, maxSide = FRAME_MAX_SIDE }: { alpha?: boolean; as?: string; maxSide?: number } = {},
): Promise<{ blob: Blob; width: number; height: number; transparent: boolean }> {
  const bitmap = await createImageBitmap(file)
  const size = fitWithin(bitmap.width, bitmap.height, maxSide)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, size.width, size.height)
  bitmap.close()
  const transparent = alpha && hasTransparency(ctx.getImageData(0, 0, size.width, size.height).data)
  const type = as ?? ((await canMakeWebp()) ? 'image/webp' : alpha ? 'image/png' : 'image/jpeg')
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, FRAME_QUALITY))
  canvas.width = canvas.height = 0 // let the browser drop the pixels now
  if (!blob) throw new Error('unreadable image')
  return { blob, ...size, transparent }
}

/**
 * Run `task` for 0..count-1, at most `parallel` at a time, in order of starting. Stops at the first error
 * (after the ones already running finish) and throws it.
 */
export async function eachLimited(count: number, parallel: number, task: (n: number) => Promise<void>): Promise<void> {
  let next = 0
  let failed: unknown = null
  const worker = async () => {
    while (failed == null && next < count) {
      const n = next++
      try {
        await task(n)
      } catch (err) {
        failed ??= err
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, count) }, worker))
  if (failed != null) throw failed
}

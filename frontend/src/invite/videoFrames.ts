/**
 * An opening animation's frames taken from a video (an MP4 exported from a video editor) instead of a folder of
 * pictures: played here in the browser and captured at the animation's frames per second, each frame shrunk and
 * encoded as the picture frames are (convertPicture), ready to upload as they are.
 */
import { FRAME_MAX_SIDE, FRAME_QUALITY, canMakeWebp, fitWithin } from './frames'

/** The most frames an opening animation can have (the server's openings.MAX_FRAMES). */
export const MAX_OPENING_FRAMES = 600

/** A video file the frames can be taken from (MP4, also a phone's MOV or a WebM). */
export function isVideo(file: { name: string; type: string }): boolean {
  return /^video\/(mp4|quicktime|webm)$/.test(file.type) || /\.(mp4|m4v|mov|webm)$/i.test(file.name)
}

/** How many frames a video of `duration` seconds makes at `fps` (at least one). */
export function videoFrameCount(duration: number, fps: number): number {
  return Math.max(1, Math.round(duration * fps))
}

/** When frame `n` of `count` is shown, in seconds: the middle of its moment, never past the video's end. */
export function videoFrameTime(n: number, fps: number, duration: number): number {
  return Math.min((n + 0.5) / fps, Math.max(0, duration - 0.001))
}

export interface VideoFrames {
  /** The frames, named in order (frame0001.webp, …), already converted. */
  files: File[]
  width: number
  height: number
}

/** The video can't be read here (its codec, or a browser without video). */
export class UnreadableVideo extends Error {}
/** It makes more frames than an animation can have. */
export class TooManyVideoFrames extends Error {
  constructor(readonly frames: number) {
    super('too many frames')
  }
}

function once(target: EventTarget, ok: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      target.removeEventListener(ok, done)
      target.removeEventListener('error', failed)
      resolve()
    }
    const failed = () => {
      target.removeEventListener(ok, done)
      reject(new UnreadableVideo('unreadable video'))
    }
    target.addEventListener(ok, done, { once: true })
    target.addEventListener('error', failed, { once: true })
    signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true })
  })
}

/**
 * The frames of `file` at `fps`: at most `max` (else TooManyVideoFrames, before any is taken). `onFrame` is told
 * each one taken. Seeks to each frame's moment in turn and draws it (one at a time, so memory holds only the
 * small converted frames).
 */
export async function videoFrames(
  file: Blob,
  fps: number,
  { max, onFrame, signal }: { max: number; onFrame?: (done: number, total: number) => void; signal?: AbortSignal },
): Promise<VideoFrames> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const canvas = document.createElement('canvas')
  try {
    video.src = url
    if (video.readyState < 1) await once(video, 'loadedmetadata', signal)
    const duration = video.duration
    if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth) throw new UnreadableVideo('unreadable video')
    const total = videoFrameCount(duration, fps)
    if (total > max) throw new TooManyVideoFrames(total)
    const size = fitWithin(video.videoWidth, video.videoHeight, FRAME_MAX_SIDE)
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    const type = (await canMakeWebp()) ? 'image/webp' : 'image/jpeg'
    const ext = type === 'image/webp' ? 'webp' : 'jpg'
    const digits = Math.max(4, String(total).length)
    const files: File[] = []
    for (let n = 0; n < total; n++) {
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError')
      const seeked = once(video, 'seeked', signal)
      video.currentTime = videoFrameTime(n, fps, duration)
      await seeked
      ctx.drawImage(video, 0, 0, size.width, size.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, FRAME_QUALITY))
      if (!blob) throw new UnreadableVideo('unreadable video')
      files.push(new File([blob], `frame${String(n + 1).padStart(digits, '0')}.${ext}`, { type }))
      onFrame?.(n + 1, total)
    }
    return { files, ...size }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

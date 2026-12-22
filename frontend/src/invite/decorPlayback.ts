/**
 * How an animated end-scene decoration plays (InviteDecor): its frames in order, as many times as set, and
 * back to its first frame when the intro returns over it.
 *
 * A play is counted in steps, one frame each. A cycle is the frames once (0..n-1) or, smooth, forward then
 * back without doubling the ends (0..n-1, n-2..1; with 2 frames, 0 1). A finite play ends on the last frame, or (smooth) back on
 * frame 0.
 */

/** How many steps one cycle takes. */
export function cycleLength(count: number, smooth: boolean): number {
  return smooth && count > 1 ? 2 * count - 2 : Math.max(1, count)
}

/** The frame shown at step `k` (0 first). */
export function frameOfStep(k: number, count: number, smooth: boolean): number {
  const length = cycleLength(count, smooth)
  const i = k % length
  return i < count ? i : length - i
}

/** The last step of a play repeated `loops` times (0: forever, Infinity). */
export function lastStep(count: number, loops: number, smooth: boolean): number {
  if (!loops) return Infinity
  return loops * cycleLength(count, smooth) + (smooth && count > 1 ? 1 : 0) - 1
}

/** A rewind runs this many times faster than the frames play, and never longer than REWIND_MAX_MS (the
 * intro's frames fading back in over it). */
export const REWIND_SPEED = 3
export const REWIND_MAX_MS = 500

/** How long rewinding from frame `from` to 0 takes. */
export function rewindLength(from: number, durations: number[]): number {
  let total = 0
  for (let n = 1; n <= from; n++) total += durations[n] ?? 0
  return Math.min(REWIND_MAX_MS, total / REWIND_SPEED)
}

/** The frame shown `elapsed` ms into a rewind from frame `from` lasting `length` ms: frames are skipped
 * evenly when there are more than the time allows. */
export function rewindFrame(from: number, elapsed: number, length: number): number {
  if (length <= 0 || elapsed >= length) return 0
  return Math.max(0, Math.round(from * (1 - elapsed / length)))
}

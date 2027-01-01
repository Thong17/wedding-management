<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { LayerFrames } from '@/invite/config'
import { frameOfStep, lastStep, rewindFrame, rewindFrames, rewindLength, upcomingFrames } from '@/invite/decorPlayback'
import { frameUrl, keptFrame, loadFrame } from '@/invite/frames'
import { FrameWindow, LATER, LOOP_BUDGET, NOW, windowSize, type Picture } from '@/invite/frameWindow'
import { onPageResume } from '@/invite/pageResume'

/**
 * An end-scene layer uploaded as an animation, played as its frames on a canvas (so it starts with the
 * invitation, and goes back to its start as the intro returns, rather than running on the browser's own
 * clock as an animated picture would).
 *
 * - playing: from frame 0 (or, coming back during a rewind, from where the rewind got to), each frame for its
 *   own length, `loops` times (0: forever), forward then back when smooth. A finite play holds its last frame.
 * - not playing: it rewinds to frame 0, quickly (decorPlayback.rewindLength), then holds it.
 *
 * Its frames (frameWindow.ts) download after the intro's and its idle loop's, so they don't slow the intro down
 * on a guest's first visit (along with them once it plays: the invitation is open), and only the next few it plays are kept decoded (all of them would take hundreds of
 * MB on a phone). Until they are there (and under reduced motion) it shows `poster`, the layer's still (frame 0).
 * Like a video buffering, a play begins once the frames still to come will be there before it reaches them, at
 * the speed they are arriving (frame 0 held till then; at once when they are all there, or arrive fast enough):
 * begun sooner, on a guest's first visit (nothing in the browser's cache yet), it would run ahead of the
 * downloads and stop at each frame not there yet, a few frames at a time (on an iPhone, for seconds at a time).
 * One canvas, so the classes and styles given to it (its place, how it comes in and goes) are its own.
 * `data-frame` tells which frame is drawn. A frame that fails to load is passed over (the one before stays).
 */
const props = defineProps<{ frames: LayerFrames; poster: string | null; playing: boolean }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const canvas = ref<HTMLCanvasElement | null>(null)
const sized = ref(false)
const shown = ref(0)
let drawn = -1 // the frame on the canvas (-1: none yet, or the poster)

let frames: FrameWindow | null = null
let size = 8
function makeFrames() {
  frames?.dispose()
  frames = null
  drawn = -1
  through = false
  waitedFrom = null
  if (reduced) return
  // Its size isn't known until a frame is there: as a phone's frames (the most it can be).
  size = windowSize(720, 1280, LOOP_BUDGET)
  frames = new FrameWindow(props.frames.frames_url, props.frames.count, size, arrived, { priority: turn(), played: true })
  wantNext()
}
/** Its downloads' turn: after the intro's until it plays (the invitation open), then along with them. */
const turn = () => (props.playing ? NOW : LATER)
/** A frame became ready: drawn if it is the one waited for (a running play draws its own). */
function arrived(n: number) {
  if (n === drawn) drawn = -1 // decoded again (back on the page): drawn again
  if (!raf && n === (props.playing ? frameOfStep(step, props.frames.count, props.frames.smooth) : 0)) draw(n)
}
/** Keeps the frames the play needs next decoded (rewinding: those back to frame 0; held: those it starts with). */
function wantNext(rewindingFrom?: number) {
  const { count, loops, smooth } = props.frames
  if (rewindingFrom != null) frames?.keep(rewindFrames(rewindingFrom, size))
  else frames?.keep(upcomingFrames(props.playing ? step : 0, count, loops, smooth, size))
}

function paint(img: Picture) {
  const el = canvas.value
  if (!el) return false
  if (!sized.value) {
    ;[el.width, el.height] = 'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height]
    sized.value = true
  }
  const ctx = el.getContext('2d')
  if (!ctx) return false
  ctx.clearRect(0, 0, el.width, el.height)
  ctx.drawImage(img, 0, 0, el.width, el.height)
  return true
}
function draw(n: number) {
  if (n === drawn) return // already showing
  const img = frames?.get(n)
  if (!img) return // not there yet: the last one drawn stays
  if (paint(img)) {
    drawn = n
    shown.value = n
  }
}
// The still, until frame 0 is there (and, under reduced motion, instead of the frames).
async function showPoster() {
  const src = props.poster ?? frameUrl(props.frames.frames_url, 0)
  if ((await loadFrame(src)) && drawn < 0) {
    const img = keptFrame(src)
    if (img) paint(img)
  }
}

// Playing: the step reached and when it began. Rewinding: from which frame, when, for how long.
let step = 0
let stepStart = 0
let rewind: { from: number; start: number; length: number } | null = null
let raf = 0

function tick(now: number) {
  raf = 0
  const { count, durations, loops, smooth } = props.frames
  if (rewind) {
    const n = rewindFrame(rewind.from, now - rewind.start, rewind.length)
    wantNext(n)
    draw(n)
    if (n === 0) {
      rewind = null
      wantNext()
      return
    }
  } else {
    const length = (k: number) => durations[frameOfStep(k, count, smooth)] ?? 40
    if (frames && !playsThrough(now)) {
      // Still downloading: held where it is (frame 0 on a first play), its clock starting once it can play on.
      stepStart = now
      wantNext()
      draw(frameOfStep(step, count, smooth))
      raf = requestAnimationFrame(tick)
      return
    }
    if (now - stepStart > length(step) + 1000) stepStart = now // back from a hidden tab: carry on, don't race through
    const last = lastStep(count, loops, smooth)
    // A frame that isn't ready yet holds the play there, so it never skips ahead past it.
    while (step < last && frames?.ready(frameOfStep(step, count, smooth)) && now - stepStart >= length(step)) {
      stepStart += length(step)
      step++
    }
    wantNext()
    draw(frameOfStep(step, count, smooth))
    if (step >= last) return
  }
  raf = requestAnimationFrame(tick)
}

// Buffering: whether the play can begin and run on without waiting for a download (see above). Measured from
// when it began waiting: how fast its frames arrive (in its order, frame 0 on), against how fast it plays them.
const MEASURE_MS = 800 // at least this long before a guess at the speed
const MARGIN = 1.25 // downloads taken as this much slower than measured
let through = false // it can: (once true, a play goes on; a frame that's late then holds it as before)
let waitedFrom: { at: number; run: number } | null = null
function playsThrough(now: number): boolean {
  if (through || !frames) return true
  if (frames.loaded) return (through = true)
  const run = frames.downloadedRun
  if (!waitedFrom) waitedFrom = { at: now, run }
  const took = now - waitedFrom.at
  const arrived = run - waitedFrom.run
  if (took < MEASURE_MS || arrived <= 0) return false
  const perFrame = (took / arrived) * MARGIN // ms each download takes
  const { count, durations, smooth } = props.frames
  // From the frame showing: how long the play takes to reach frame k, and whether frame k will be there by then
  // (the first and the last still to come are enough to look at: in between it's on the way from one to the other).
  const from = frameOfStep(step, count, smooth)
  const reach = (k: number) => {
    let ms = 0
    for (let i = from; i < k; i++) ms += durations[i] ?? 40
    return ms
  }
  const inTime = (k: number) => (k - run + 1) * perFrame <= reach(k)
  return (through = run >= count || (inTime(Math.max(run, from)) && inTime(count - 1)))
}

function start() {
  cancelAnimationFrame(raf)
  raf = 0
  if (frames) frames.priority = turn()
  if (reduced) return // the still only
  const now = performance.now()
  if (props.playing) {
    // Forward from the frame shown (0 after a whole rewind; where an interrupted one got to).
    step = shown.value
    stepStart = now
    rewind = null
  } else {
    const from = shown.value
    rewind = from > 0 ? { from, start: now, length: rewindLength(from, props.frames.durations) } : null
    step = 0
    if (!rewind) return wantNext()
  }
  raf = requestAnimationFrame(tick)
}

watch(() => props.playing, start)
watch(
  () => props.frames.frames_url,
  () => {
    sized.value = false
    shown.value = 0
    step = 0
    makeFrames()
    void showPoster()
    start()
  },
)
/**
 * Back on the page after it was hidden (see pageResume): a new canvas with the frame showing drawn again, and the
 * frames decoded again, each drawn again as it is ready (an iPhone may have dropped their memory meanwhile).
 */
function resume() {
  frames?.redecode()
  const el = canvas.value
  if (el && sized.value) el.width = el.width // a new canvas (setting its size clears it)
  const n = drawn
  drawn = -1
  if (n >= 0) draw(n)
  if (drawn < 0) void showPoster()
}
let stopResume: (() => void) | null = null
onMounted(() => {
  stopResume = onPageResume(resume)
  canvas.value?.addEventListener('contextrestored', resume)
  makeFrames()
  void showPoster()
  if (props.playing) start()
})
onBeforeUnmount(() => {
  stopResume?.()
  canvas.value?.removeEventListener('contextrestored', resume)
  cancelAnimationFrame(raf)
  frames?.dispose()
  frames = null
})
</script>

<template>
  <canvas ref="canvas" :data-frame="shown" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { LayerFrames } from '@/invite/config'
import { frameOfStep, lastStep, rewindFrame, rewindLength } from '@/invite/decorPlayback'
import { frameUrl, keptFrame, loadFrame } from '@/invite/frames'

/**
 * An end-scene layer uploaded as an animation, played as its frames on a canvas (so it starts with the
 * invitation, and goes back to its start as the intro returns, rather than running on the browser's own
 * clock as an animated picture would).
 *
 * - playing: from frame 0 (or, coming back during a rewind, from where the rewind got to), each frame for its
 *   own length, `loops` times (0: forever), forward then back when smooth. A finite play holds its last frame.
 * - not playing: it rewinds to frame 0, quickly (decorPlayback.rewindLength), then holds it.
 *
 * Until its frames are loaded (and under reduced motion) it shows `poster`, the layer's still (frame 0). One
 * canvas, so the classes and styles given to it (its place, how it comes in and goes) are its own.
 * `data-frame` tells which frame is drawn. A frame that fails to load is passed over (the one before stays).
 */
const props = defineProps<{ frames: LayerFrames; poster: string | null; playing: boolean }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const canvas = ref<HTMLCanvasElement | null>(null)
const sized = ref(false)
const shown = ref(0)

const url = (n: number) => frameUrl(props.frames.frames_url, n)
// Each frame once it has loaded (true) or failed to (false); a new set of frames starts a new list.
let loaded: boolean[] = []

function paint(img: HTMLImageElement) {
  const el = canvas.value
  if (!el) return false
  if (!sized.value) {
    el.width = img.naturalWidth
    el.height = img.naturalHeight
    sized.value = true
  }
  const ctx = el.getContext('2d')
  if (!ctx) return false
  ctx.clearRect(0, 0, el.width, el.height)
  ctx.drawImage(img, 0, 0, el.width, el.height)
  return true
}
function draw(n: number) {
  const img = keptFrame(url(n))
  if (!loaded[n] || !img) return // not there yet: the last one drawn stays
  if (paint(img)) shown.value = n
}
// The still, until frame 0 is there (and, under reduced motion, instead of the frames).
async function showPoster() {
  const src = props.poster ?? url(0)
  if ((await loadFrame(src)) && !loaded[0]) {
    const img = keptFrame(src)
    if (img) paint(img)
  }
}

// The frames load in order, two at a time, frame 0 first.
let cancelled = false
async function loadAll() {
  const count = props.frames.count
  const mine: boolean[] = (loaded = [])
  const frameUrlOf = props.frames.frames_url
  let next = 0
  const worker = async () => {
    while (!cancelled && mine === loaded && next < count) {
      const n = next++
      const ok = await loadFrame(frameUrl(frameUrlOf, n))
      if (mine !== loaded) return // other frames since
      mine[n] = ok
      if (n === 0 && !raf) draw(0) // the rest are drawn by the play as it reaches them
    }
  }
  await Promise.all([worker(), worker()])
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
    draw(n)
    if (n === 0) {
      rewind = null
      return
    }
  } else {
    const length = (k: number) => durations[frameOfStep(k, count, smooth)] ?? 40
    if (now - stepStart > length(step) + 1000) stepStart = now // back from a hidden tab: carry on, don't race through
    const last = lastStep(count, loops, smooth)
    // A frame that isn't loaded yet holds the play there, so it never skips ahead past it.
    while (step < last && loaded[frameOfStep(step, count, smooth)] !== undefined && now - stepStart >= length(step)) {
      stepStart += length(step)
      step++
    }
    draw(frameOfStep(step, count, smooth))
    if (step >= last) return
  }
  raf = requestAnimationFrame(tick)
}

function start() {
  cancelAnimationFrame(raf)
  raf = 0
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
    if (!rewind) return
  }
  raf = requestAnimationFrame(tick)
}

watch(() => props.playing, start)
watch(
  () => props.frames.frames_url,
  () => {
    loaded = []
    sized.value = false
    shown.value = 0
    step = 0
    void showPoster()
    if (reduced) return
    void loadAll()
    start()
  },
)
onMounted(() => {
  void showPoster()
  if (reduced) return
  void loadAll()
  if (props.playing) start()
})
onBeforeUnmount(() => {
  cancelled = true
  cancelAnimationFrame(raf)
})
</script>

<template>
  <canvas ref="canvas" :data-frame="shown" />
</template>

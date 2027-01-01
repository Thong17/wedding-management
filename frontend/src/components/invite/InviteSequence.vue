<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { InviteOpening } from '@/invite/config'
import { frameOfStep, lastStep, rewindFrame, rewindFrames, rewindLength, upcomingFrames } from '@/invite/decorPlayback'
import { frameAt, frameUrl, keptFrame, loadFrame } from '@/invite/frames'
import { FrameWindow, LOOP_BUDGET, windowSize, type Picture } from '@/invite/frameWindow'
import type { InviteLabels } from '@/invite/labels'
import { onPageResume } from '@/invite/pageResume'

/**
 * A library opening animation (InviteOpening) in place of the drawn cover: its frames on a canvas, filling the
 * invitation's frame: filling it and cropping ("cover", as a video would), or stretched to its corners when the
 * animation says so (fit: "stretch", so a screen of another shape loses nothing).
 *
 * - scroll: the guest's scrolling (or swiping) moves through the frames, forward and back; reaching the last
 *   frame opens the invitation (`open`, then `done` once the frames fade into the end scene behind).
 * - autoplay: a tap opens it (`open`); the frames then play through at the style's fps (mode "opening").
 *
 * Closing (the invitation's close button, mode "closing"): autoplay plays the frames backwards; scroll comes
 * back on its last frame, so scrolling up plays the curtain closed again. Either way `closed` follows.
 * Frames load in the background (frameWindow.ts); one not ready yet shows the nearest one that is.
 *
 * An idle loop (opening.idle_frames) plays on the first screen instead of frame 0, until the guest scrolls or
 * taps: it then runs back to its own frame 0 (at most decorPlayback.REWIND_MAX_MS, the scrolling held meanwhile)
 * and the frames carry on from theirs. Back at the start and left there (IDLE_BACK_MS), it plays again.
 */
const props = defineProps<{
  opening: InviteOpening
  mode: 'idle' | 'opening' | 'closing'
  labels: InviteLabels
}>()
// `fading`: the frames start dissolving into the end scene (the page under them can start coming in).
const emit = defineEmits<{ open: []; fading: []; done: []; closed: []; start: [] }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const count = computed(() => Math.max(1, props.opening.frame_count))
const scrolls = computed(() => props.opening.playback === 'scroll')

// The frames (frameWindow.ts): each downloaded once for the page and kept compressed, and only those around the
// one showing kept decoded, so a phone never runs short of memory and has to decode them again mid-swipe.
let frames: FrameWindow | null = null
let disposed = false
function makeFrames() {
  frames?.dispose()
  const template = props.opening.frames_url
  frames = template ? new FrameWindow(template, count.value, windowSize(props.opening.width, props.opening.height), arrived) : null
}
/** A frame became ready: painted if it is nearer the one wanted than the one showing. */
function arrived(n: number) {
  if (looping) return // the loop shows: the frames are painted once it is over
  if (n === drawn) drawn = -1 // decoded again (back on the page): painted again
  if (drawn < 0 || Math.abs(n - shown) < Math.abs(drawn - shown)) schedulePaint()
}
/** Resolves once the last frame is ready (or after `ms`, so closing never waits forever). */
function lastFrameReady(ms = 3000): Promise<void> {
  frames?.want(count.value - 1, -1)
  const until = performance.now() + ms
  return new Promise((resolve) => {
    const check = () => (!frames || frames.ready(count.value - 1) || disposed || performance.now() > until ? resolve() : setTimeout(check, 40))
    check()
  })
}

const canvas = ref<HTMLCanvasElement | null>(null)
let shown = 0 // the frame wanted
let drawn = -1 // the frame actually on the canvas (-1: none, or something else painted over it)
let direction: 1 | -1 = 1 // which way the frames are moving
let paintRaf = 0
/**
 * Show frame `n` (or the nearest one ready). Painted at the next screen refresh, once however many scroll events
 * come before it, and not at all if it is the frame already showing; `now`: painted at once (inside a
 * requestAnimationFrame already, or before something that needs it shown).
 */
function draw(n: number, now = false) {
  if (n !== shown) direction = n > shown ? 1 : -1
  shown = n
  frames?.want(n, direction)
  if (now) paintNow()
  else schedulePaint()
}
function schedulePaint() {
  if (!paintRaf) {
    paintRaf = requestAnimationFrame(() => {
      paintRaf = 0
      paintNow()
    })
  }
}
/** Paint the frame wanted (or the nearest one ready); `force`: even if it is the one showing (a resized canvas). */
function paintNow(force = false) {
  if (looping) {
    paintLoop(loopShown, force) // the loop shows meanwhile (and is drawn again after a resize)
    return
  }
  const hit = frames?.nearest(shown)
  if (!hit) {
    if (drawn < 0 && shown === 0) paintFirst()
    return
  }
  if ((hit.n === drawn && !force) || !paint(hit.picture)) return
  drawn = hit.n
  canvas.value!.dataset.frame = String(hit.n) // which frame shows (for tests and debugging)
  canvas.value!.dataset.decoded = String(frames!.decoded) // how many are kept decoded
}
/**
 * The first frame as the loading screen fetched it (a plain picture, already decoded): painted at once, so the
 * intro never opens on a black screen while its own copy goes through the download queue and is decoded (on a
 * guest's first visit, for a moment or a few seconds). The frames' own copy replaces it as soon as it is ready.
 */
const firstFrame = () => (props.opening.frames_url ? frameUrl(props.opening.frames_url, 0) : null)
function paintFirst() {
  const url = firstFrame()
  const img = url ? keptFrame(url) : undefined
  if (img?.complete && img.naturalWidth) paint(img)
}
/** A picture fit into the canvas: "cover", or stretched to it (fit: "stretch"). */
function paint(img: Picture): boolean {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  const [width, height] = 'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height]
  if (!el || !ctx || !width) return false
  if (props.opening.fit === 'stretch') {
    ctx.drawImage(img, 0, 0, el.width, el.height)
    return true
  }
  const scale = Math.max(el.width / width, el.height / height)
  const w = width * scale
  const h = height * scale
  ctx.drawImage(img, (el.width - w) / 2, (el.height - h) / 2, w, h)
  return true
}

// The idle loop: its frames (frameWindow.ts: downloaded in order, along with the intro's, and only the next few
// it plays kept decoded), and playing them (see decorPlayback).
const IDLE_BACK_MS = 600
const idle = computed(() => (reduced ? null : props.opening.idle_frames ?? null))
let loopFrames: FrameWindow | null = null
let loopSize = 8
let loopCanStart = false // its frame 0 has been ready
let loopDrawn = -1 // the loop's frame on the canvas (-1: none, or the intro's frames painted over it)
let looping = false // the loop shows, instead of frame 0
let loopShown = 0
let loopStep = 0
let loopStepStart = 0
let loopRewind: { from: number; start: number; length: number } | null = null
let afterRewind: (() => void) | null = null
let loopRaf = 0
let idleTimer: ReturnType<typeof setTimeout> | undefined
function loadLoop() {
  loopFrames?.dispose()
  loopFrames = null
  loopDrawn = -1
  loopCanStart = false
  const loop = idle.value
  if (!loop) return
  loopSize = windowSize(props.opening.width, props.opening.height, LOOP_BUDGET)
  const mine = (loopFrames = new FrameWindow(loop.frames_url, loop.count, loopSize, (n) => {
    if (loopFrames !== mine) return
    if (looping && n === loopDrawn) paintLoop(n, true) // decoded again (back on the page): painted again
    if (n !== 0) return
    loopCanStart = true
    if (!looping && atStart()) startLoop()
  }, { played: true }))
}
/** Keeps the frames the loop shows next decoded (running back: those back to its frame 0). */
function wantLoop(rewindingFrom?: number) {
  const loop = idle.value
  if (!loop) return
  if (rewindingFrom != null) loopFrames?.keep(rewindFrames(rewindingFrom, loopSize))
  else loopFrames?.keep(upcomingFrames(looping ? loopStep : 0, loop.count, loop.loops, loop.smooth, loopSize))
}
/** Paint the loop's frame n (if ready); `force`: even if it is the one showing (a resized canvas). */
function paintLoop(n: number, force = false) {
  if (n === loopDrawn && !force) return
  const img = loopFrames?.get(n)
  if (!img || !paint(img)) return
  drawn = -1 // painted over the frame
  loopDrawn = n
  loopShown = n
  canvas.value!.dataset.idle = String(n)
}
/** On the first screen, waiting for the guest: where the loop plays. */
function atStart() {
  // Its frame 0 there (once it is, the loop may start again while it decodes again: it waits on it).
  if (!idle.value || !(loopFrames?.get(0) || loopCanStart) || props.mode !== 'idle' || fading.value) return false
  // Not while hidden (the invitation open over it): it would play there for nothing.
  if (!scroller.value?.clientHeight) return false
  return scrolls.value ? (scroller.value?.scrollTop ?? 0) <= 1 : shown === 0
}
function startLoop() {
  cancelAnimationFrame(loopRaf)
  clearTimeout(idleTimer)
  looping = true
  loopStep = 0
  loopStepStart = performance.now()
  loopRewind = null
  afterRewind = null
  wantLoop()
  paintLoop(0)
  loopRaf = requestAnimationFrame(loopTick)
}
function loopTick(now: number) {
  loopRaf = 0
  const loop = idle.value
  if (!loop || !looping) return
  if (loopRewind) {
    const n = rewindFrame(loopRewind.from, now - loopRewind.start, loopRewind.length)
    wantLoop(n)
    paintLoop(n)
    if (n === 0) return endLoop()
  } else {
    const { count, durations, loops, smooth } = loop
    const last = lastStep(count, loops, smooth)
    const length = (k: number) => durations[frameOfStep(k, count, smooth)] ?? 100
    if (now - loopStepStart > length(loopStep) + 1000) loopStepStart = now // back from a hidden tab
    // A frame not ready yet holds the loop there; one that failed to load is passed over.
    while (loopStep < last && loopFrames?.ready(frameOfStep(loopStep, count, smooth)) && now - loopStepStart >= length(loopStep)) {
      loopStepStart += length(loopStep)
      loopStep++
    }
    wantLoop()
    paintLoop(frameOfStep(loopStep, count, smooth))
    if (loopStep >= last) return // a finite play holds its last frame
  }
  loopRaf = requestAnimationFrame(loopTick)
}
/** The loop is over (run back to its frame 0): the frames show again, and what waited for it goes on. */
function endLoop() {
  cancelAnimationFrame(loopRaf)
  looping = false
  loopRewind = null
  loopDrawn = -1
  wantLoop() // ready to play again from its start
  delete canvas.value?.dataset.idle
  draw(shown)
  const then = afterRewind
  afterRewind = null
  then?.()
}
/** The guest scrolled or tapped: the loop runs back to its frame 0, then `then` (at once with no loop). */
function handOver(then: () => void) {
  clearTimeout(idleTimer)
  if (!looping) return then()
  afterRewind = then
  if (loopRewind) return
  const from = loopShown
  if (from === 0 || !idle.value) return endLoop()
  cancelAnimationFrame(loopRaf)
  loopRewind = { from, start: performance.now(), length: rewindLength(from, idle.value.durations) }
  loopRaf = requestAnimationFrame(loopTick)
}
function stopLoop() {
  clearTimeout(idleTimer)
  if (looping) {
    afterRewind = null
    endLoop()
  }
}
/** Back at the start: the loop plays again once the guest has stayed there a moment. */
function loopSoon() {
  clearTimeout(idleTimer)
  if (!idle.value || looping) return
  idleTimer = setTimeout(() => atStart() && startLoop(), IDLE_BACK_MS)
}

// The canvas at the frame's size in device pixels (at most 2×), kept in step with it.
let resizes: ResizeObserver | null = null
function fit() {
  const el = canvas.value
  if (!el) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  el.width = Math.max(1, Math.round(el.clientWidth * ratio))
  el.height = Math.max(1, Math.round(el.clientHeight * ratio))
  paintNow(true) // resizing cleared it
}

// Scroll: progress through the spacer below the sticky canvas.
const scroller = ref<HTMLElement | null>(null)
let opened = false
let atFirst = true // scrolled to its first frame (where it starts)
function onScroll() {
  const el = scroller.value
  if (!el || props.mode !== 'idle') return
  const room = el.scrollHeight - el.clientHeight
  // Within a pixel of the top counts as the start (a scaled preview may rest a fraction of one down).
  const progress = room > 0 ? (el.scrollTop <= 1 ? 0 : el.scrollTop / room) : 1
  quietHint()
  if (progress <= 0 && !atFirst) emit('start') // scrolled back to its first frame
  atFirst = progress <= 0
  if (looping) {
    if (progress > 0) handOver(onScroll) // the frames follow from where the scroll is by then
    return
  }
  draw(frameAt(progress, count.value))
  if (progress <= 0) loopSoon()
  else clearTimeout(idleTimer)
  if (progress >= 0.995 && props.mode === 'idle' && !opened) {
    opened = true
    emit('open')
  } else if (progress < 0.98) {
    opened = false
  }
}

// Autoplay: frames in time with the clock (skipping some on a slow phone rather than slowing down).
let raf = 0
function play(forward: boolean, then: () => void, most = Infinity) {
  cancelAnimationFrame(raf)
  const start = performance.now()
  const duration = Math.min(most, (count.value / Math.max(1, props.opening.fps)) * 1000)
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    draw(frameAt(forward ? t : 1 - t, count.value), true)
    if (t < 1) raf = requestAnimationFrame(step)
    else then()
  }
  raf = requestAnimationFrame(step)
}

// Fading: the frames dissolve into the end scene behind (opening) or come back over it (closing).
const fading = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
const FADE_MS = 600
// Closing plays the frames back at their speed, but in at most this long.
const CLOSE_MOST_MS = 2500
function fadeThen(then: () => void) {
  fading.value = true
  clearTimeout(timer)
  timer = setTimeout(then, reduced ? 0 : FADE_MS)
}

watch(
  () => props.mode,
  async (mode) => {
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    if (mode === 'opening') {
      const out = () => {
        emit('fading')
        fadeThen(() => emit('done'))
      }
      if (scrolls.value || reduced) {
        stopLoop()
        out()
      } else handOver(() => play(true, out))
    } else if (mode === 'closing') {
      stopLoop()
      // Back over the end scene on the last frame, then the frames run backwards (whatever the playback: a
      // scroll animation ends back at its start, ready to scroll again).
      fading.value = true
      await lastFrameReady()
      if (props.mode !== 'closing') return
      draw(count.value - 1, true)
      await nextTick()
      requestAnimationFrame(() => (fading.value = false))
      const back = () => {
        const el = scroller.value
        if (el) el.scrollTop = 0
        opened = false
        emit('closed')
      }
      timer = setTimeout(() => (reduced ? (draw(0), back()) : play(false, back, CLOSE_MOST_MS)), reduced ? 0 : FADE_MS)
    } else {
      fading.value = false
      loopSoon() // back at the start (a tap one played back): the loop again
    }
  },
  // Also as it appears: the close button brings it back already "closing".
  { immediate: true },
)

/**
 * A scroll animation taken back by scrolling up from the welcome screen: it shows again on (nearly) its last
 * frame, fading in over the end scene, so the guest scrolls it backwards with the same scroll. It stops just
 * short of its end (BACK_AT), so scrolling down again, however little, opens it again (at 0.995, onScroll).
 */
const BACK_AT = 0.99
// It is called while still hidden (display: none, which can't be scrolled): it waits to be shown, as the
// page goes back to the cover, before scrolling to its end. On a page opened straight away (the designer's
// preview) the frames were never played: their last one may not be loaded yet, so it waits for it too.
let showing = 0
async function showEnd() {
  stopLoop()
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  const turn = ++showing
  opened = false
  fading.value = true
  shown = count.value - 1
  await nextTick()
  const el = scroller.value
  for (let i = 0; el && el.clientHeight === 0 && i < 30; i++) await new Promise((r) => requestAnimationFrame(r))
  if (turn !== showing || disposed) return
  const room = el ? el.scrollHeight - el.clientHeight : 0
  if (el) el.scrollTop = Math.floor(room * BACK_AT)
  await lastFrameReady(1500)
  if (turn !== showing || disposed || props.mode !== 'idle') return
  if (el && room > 0) draw(frameAt(el.scrollTop / room, count.value), true) // where it is (maybe scrolled meanwhile)
  requestAnimationFrame(() => (fading.value = false))
  if (scrolls.value) hintGone.value = false // back in it: the hint shows again, as it does for a tap one
}
/** Scrolling handed on from the page (a wheel or a touch still aimed at it as the frames come back). */
function scrollBy(dy: number) {
  scroller.value?.scrollBy({ top: dy })
}
/** At its very start, waiting (a scroll one at its top, a tap one not yet tapped): going back from here leaves it. */
function atBeginning(): boolean {
  if (props.mode !== 'idle') return false
  return scrolls.value ? (scroller.value?.scrollTop ?? 0) <= 1 : true
}
defineExpose({ showEnd, scrollBy, atBeginning })

// The hint ("scroll down to open") shows until the guest scrolls; it comes back when they stop part-way
// (HINT_BACK_MS still), and when they come back into the frames from the invitation (showEnd).
const hintGone = ref(true) // shown just after mounting, so it fades in
const HINT_BACK_MS = 1500
let hintTimer: ReturnType<typeof setTimeout> | undefined
function quietHint() {
  hintGone.value = true
  clearTimeout(hintTimer)
  hintTimer = setTimeout(() => {
    if (props.mode === 'idle' && !opened) hintGone.value = false
  }, HINT_BACK_MS)
}
onMounted(() => requestAnimationFrame(() => requestAnimationFrame(() => (hintGone.value = false))))
onBeforeUnmount(() => clearTimeout(hintTimer))
function onTap() {
  if (!scrolls.value && props.mode === 'idle') emit('open')
}
function onKey(e: KeyboardEvent) {
  if ((e.key === 'Enter' || e.key === ' ') && !scrolls.value && props.mode === 'idle') {
    e.preventDefault()
    emit('open')
  }
}

/**
 * Back on the page after it was hidden (see pageResume): a new canvas with the frame showing painted again, and
 * the frames decoded again, each painted again as it is ready. An iPhone may have dropped their memory meanwhile,
 * which otherwise shows as garbage until the frame changes.
 */
function resume() {
  if (disposed) return
  frames?.redecode()
  loopFrames?.redecode()
  loopDrawn = -1
  fit()
}
let stopResume: (() => void) | null = null
onMounted(() => {
  stopResume = onPageResume(resume)
  canvas.value?.addEventListener('contextrestored', resume)
  makeFrames()
  fit()
  loadLoop()
  // (Already there, from the loading screen, on the guest's page: painted by fit; else once it loads.)
  const first = firstFrame()
  if (first) void loadFrame(first).then(() => !disposed && drawn < 0 && !looping && paintNow(true))
  if (typeof ResizeObserver !== 'undefined' && canvas.value) {
    resizes = new ResizeObserver(fit)
    resizes.observe(canvas.value)
  }
})
// The designer may switch to another animation while this one shows, and a page turned or resized may switch
// to another version of it (its tablet or laptop frames): the frame wanted stays as far through as it was.
watch(
  () => [props.opening.frames_url, props.opening.frame_count] as const,
  (_, [, before]) => {
    shown = before > 1 && count.value > 1 ? Math.round((shown / (before - 1)) * (count.value - 1)) : 0
    drawn = -1
    // The frame showing stays until the new frames' first one is ready (no blank canvas meanwhile).
    makeFrames()
    draw(shown, true)
  },
)
// A new idle loop (or none): it starts over.
watch(
  () => idle.value?.frames_url,
  () => {
    stopLoop()
    loadLoop()
  },
)
onBeforeUnmount(() => {
  disposed = true
  stopResume?.()
  canvas.value?.removeEventListener('contextrestored', resume)
  frames?.dispose()
  loopFrames?.dispose()
  cancelAnimationFrame(paintRaf)
  cancelAnimationFrame(raf)
  cancelAnimationFrame(loopRaf)
  clearTimeout(idleTimer)
  clearTimeout(timer)
  resizes?.disconnect()
})
</script>

<template>
  <div
    class="sequence"
    :class="{ fading, scrolls }"
    :role="scrolls ? undefined : 'button'"
    :tabindex="scrolls ? undefined : 0"
    :aria-label="scrolls ? undefined : labels.tapToOpen"
    @click="onTap"
    @keydown="onKey"
  >
    <div ref="scroller" class="scroller" @scroll.passive="onScroll">
      <div class="track" :style="{ '--screens': scrolls ? opening.scroll_screens : 0 }">
        <canvas ref="canvas" class="frame" aria-hidden="true" />
      </div>
    </div>
    <p class="hint" :class="{ gone: hintGone || mode !== 'idle' }">
      <span class="hint-words">
        <svg v-if="scrolls" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
        {{ scrolls ? labels.scrollToOpen : labels.tapToOpen }}
      </span>
    </p>
  </div>
</template>

<style scoped>
.sequence {
  position: absolute;
  inset: 0;
  z-index: 5;
  background: #000;
  transition: opacity 0.6s ease;
  cursor: pointer;
}
.sequence.scrolls { cursor: auto; }
/* Fading out, it still takes the guest's scrolling, so the invitation below doesn't scroll away meanwhile. */
/* Fading: taps, touches and the wheel go through to what is under it (the invitation it dissolves into), and its
   own scrolling stops at once (a flick still gliding on it would otherwise keep a phone's next swipes on it). */
.sequence.fading { opacity: 0; pointer-events: none; }
.sequence.fading .scroller { overflow-y: hidden; }
.scroller {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overscroll-behavior: none; /* no elastic bounce at its ends, which would hold on to the next swipe */
  scrollbar-width: none;
}
.scroller::-webkit-scrollbar { display: none; }
.scroller::-webkit-scrollbar { display: none; }
/* The scrolling room: the frame's own screen plus `--screens` more, through which the frames play. */
.track { position: relative; height: calc(100% * (1 + var(--screens))); }
.sequence { container-type: size; }
.frame { position: sticky; top: 0; display: block; width: 100%; height: 100cqb; }
.hint {
  position: absolute;
  left: 50%;
  bottom: max(28px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgb(0 0 0 / 0.35);
  backdrop-filter: blur(4px);
  color: #fff;
  font-size: 0.9rem;
  letter-spacing: 0.06em;
  white-space: nowrap;
  pointer-events: none;
  /* It fades in and out (and drifts a little), never appearing or vanishing at once; the pulse is on the words
     inside, since an animation of its own opacity would override the fade. */
  transition: opacity 0.7s ease, transform 0.7s ease;
}
.hint-words { display: flex; align-items: center; gap: 6px; animation: hint-pulse 2.4s ease-in-out infinite; }
.hint svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.hint.gone { opacity: 0; transform: translate(-50%, 8px); transition-duration: 0.4s; }
@keyframes hint-pulse {
  50% { opacity: 0.55; }
}
@media (prefers-reduced-motion: reduce) {
  .sequence { transition: none; }
  .hint-words { animation: none; }
  .hint, .hint.gone { transform: translateX(-50%); }
}
</style>

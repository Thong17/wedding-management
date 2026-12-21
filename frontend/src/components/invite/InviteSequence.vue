<script lang="ts">
/** Frames loaded on this page, by address: kept across the player coming and going (see loadMore). */
const FRAMES = new Map<string, HTMLImageElement>()
/** Each frame's one load, shared by every player on the page (two can show at once: the designer's side
 * preview and its full-screen Preview), each told when it is done (true if it loaded). */
const LOADS = new Map<string, Promise<boolean>>()
function loadFrame(url: string): Promise<boolean> {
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
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { InviteOpening } from '@/invite/config'
import { frameAt, frameUrl } from '@/invite/frames'
import type { InviteLabels } from '@/invite/labels'

/**
 * A library opening animation (InviteOpening) in place of the drawn cover: its frames on a canvas, filling the
 * invitation's frame ("cover" fit, as a video would).
 *
 * - scroll: the guest's scrolling (or swiping) moves through the frames, forward and back; reaching the last
 *   frame opens the invitation (`open`, then `done` once the frames fade into the end scene behind).
 * - autoplay: a tap opens it (`open`); the frames then play through at the style's fps (mode "opening").
 *
 * Closing (the invitation's close button, mode "closing"): autoplay plays the frames backwards; scroll comes
 * back on its last frame, so scrolling up plays the curtain closed again. Either way `closed` follows.
 * Frames load in order in the background; one not loaded yet shows the nearest earlier one.
 */
const props = defineProps<{
  opening: InviteOpening
  mode: 'idle' | 'opening' | 'closing'
  labels: InviteLabels
}>()
// `fading`: the frames start dissolving into the end scene (the page under them can start coming in).
const emit = defineEmits<{ open: []; fading: []; done: []; closed: [] }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const count = computed(() => Math.max(1, props.opening.frame_count))
const scrolls = computed(() => props.opening.playback === 'scroll')

// The frames, loaded in order, a few at a time; `ready[n]` once decoded. Loaded frames are kept for the page
// (FRAMES), so the player coming back (the close button) has them at once, rather than drawing each one as it
// arrives, which would show the sequence playing forwards before it plays back.
const frames: HTMLImageElement[] = []
const ready: boolean[] = []
let loading = 0
let nextToLoad = 0
let disposed = false
// Bumped when the designer switches to another animation: loads still coming in for the old one are ignored.
let generation = 0
function loadMore() {
  const template = props.opening.frames_url
  if (!template) return
  const gen = generation
  while (!disposed && loading < 6 && nextToLoad < count.value) {
    const n = nextToLoad++
    const url = frameUrl(template, n)
    const kept = FRAMES.get(url)
    if (kept?.complete) {
      // Loaded before (or failed before: then it stays missing, and the nearest earlier frame shows).
      frames[n] = kept
      ready[n] = kept.naturalWidth > 0
      continue
    }
    const load = loadFrame(url)
    frames[n] = FRAMES.get(url)!
    loading++
    load.then((ok) => {
      if (disposed || gen !== generation) return
      loading--
      ready[n] = ok
      if (ok && n <= shown && n > drawn) draw(shown) // nearer to the frame wanted than the one showing
      loadMore()
    })
  }
}
/** Resolves once the last frame is loaded (or after `ms`, so closing never waits forever). */
function lastFrameReady(ms = 3000): Promise<void> {
  const until = performance.now() + ms
  return new Promise((resolve) => {
    const check = () => (ready[count.value - 1] || disposed || performance.now() > until ? resolve() : setTimeout(check, 40))
    check()
  })
}

const canvas = ref<HTMLCanvasElement | null>(null)
let shown = 0 // the frame wanted
let drawn = -1 // the frame actually on the canvas
/** Draw frame `n` (or the nearest earlier one loaded), "cover" fit into the canvas. */
function draw(n: number) {
  shown = n
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  let i = n
  while (i > 0 && !ready[i]) i--
  const img = frames[i]
  if (!img || !ready[i]) return
  const scale = Math.max(el.width / img.naturalWidth, el.height / img.naturalHeight)
  const w = img.naturalWidth * scale
  const h = img.naturalHeight * scale
  ctx.drawImage(img, (el.width - w) / 2, (el.height - h) / 2, w, h)
  drawn = i
  el.dataset.frame = String(i) // which frame shows (for tests and debugging)
}

// The canvas at the frame's size in device pixels (at most 2×), kept in step with it.
let resizes: ResizeObserver | null = null
function fit() {
  const el = canvas.value
  if (!el) return
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  el.width = Math.max(1, Math.round(el.clientWidth * ratio))
  el.height = Math.max(1, Math.round(el.clientHeight * ratio))
  draw(shown)
}

// Scroll: progress through the spacer below the sticky canvas.
const scroller = ref<HTMLElement | null>(null)
let opened = false
function onScroll() {
  const el = scroller.value
  if (!el || props.mode !== 'idle') return
  const room = el.scrollHeight - el.clientHeight
  const progress = room > 0 ? el.scrollTop / room : 1
  draw(frameAt(progress, count.value))
  quietHint()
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
    draw(frameAt(forward ? t : 1 - t, count.value))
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
      if (scrolls.value || reduced) out()
      else play(true, out)
    } else if (mode === 'closing') {
      // Back over the end scene on the last frame, then the frames run backwards (whatever the playback: a
      // scroll animation ends back at its start, ready to scroll again).
      fading.value = true
      await lastFrameReady()
      if (props.mode !== 'closing') return
      draw(count.value - 1)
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
  if (el && room > 0) draw(frameAt(el.scrollTop / room, count.value)) // where it is (maybe scrolled meanwhile)
  requestAnimationFrame(() => (fading.value = false))
  if (scrolls.value) hintGone.value = false // back in it: the hint shows again, as it does for a tap one
}
/** Scrolling handed on from the page (a wheel or a touch still aimed at it as the frames come back). */
function scrollBy(dy: number) {
  scroller.value?.scrollBy({ top: dy })
}
defineExpose({ showEnd, scrollBy })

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

onMounted(() => {
  fit()
  loadMore()
  if (typeof ResizeObserver !== 'undefined' && canvas.value) {
    resizes = new ResizeObserver(fit)
    resizes.observe(canvas.value)
  }
})
// The designer may switch to another animation while this one shows.
watch(
  () => props.opening.frames_url,
  () => {
    generation++
    frames.length = ready.length = 0
    loading = 0
    nextToLoad = 0
    shown = 0
    drawn = -1
    canvas.value?.getContext('2d')?.clearRect(0, 0, canvas.value.width, canvas.value.height)
    loadMore()
  },
)
onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(raf)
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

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
const emit = defineEmits<{ open: []; done: []; closed: [] }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const count = computed(() => Math.max(1, props.opening.frame_count))
const scrolls = computed(() => props.opening.playback === 'scroll')

// The frames, loaded in order, a few at a time; `ready[n]` once decoded.
const frames: HTMLImageElement[] = []
const ready: boolean[] = []
let loading = 0
let nextToLoad = 0
let disposed = false
function loadMore() {
  const template = props.opening.frames_url
  if (!template) return
  while (!disposed && loading < 6 && nextToLoad < count.value) {
    const n = nextToLoad++
    const img = new Image()
    img.decoding = 'async'
    frames[n] = img
    loading++
    const settle = (ok: boolean) => {
      loading--
      ready[n] = ok
      if (ok && n <= shown && n > drawn) draw(shown) // nearer to the frame wanted than the one showing
      loadMore()
    }
    img.onload = () => (img.decode ? img.decode().then(() => settle(true), () => settle(true)) : settle(true))
    img.onerror = () => settle(false)
    img.src = frameUrl(template, n)
  }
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
  if (!el || props.mode === 'opening') return
  const room = el.scrollHeight - el.clientHeight
  const progress = room > 0 ? el.scrollTop / room : 1
  draw(frameAt(progress, count.value))
  hintGone.value ||= el.scrollTop > 8
  if (progress >= 0.995 && props.mode === 'idle' && !opened) {
    opened = true
    emit('open')
  } else if (progress < 0.98) {
    opened = false
  }
}

// Autoplay: frames in time with the clock (skipping some on a slow phone rather than slowing down).
let raf = 0
function play(forward: boolean, then: () => void) {
  cancelAnimationFrame(raf)
  const start = performance.now()
  const duration = (count.value / Math.max(1, props.opening.fps)) * 1000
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
      if (scrolls.value || reduced) fadeThen(() => emit('done'))
      else play(true, () => fadeThen(() => emit('done')))
    } else if (mode === 'closing') {
      // Back over the end scene, on the last frame, then (autoplay) the frames run backwards.
      draw(count.value - 1)
      fading.value = true
      await nextTick()
      requestAnimationFrame(() => (fading.value = false))
      timer = setTimeout(() => {
        if (scrolls.value || reduced) {
          const el = scroller.value
          if (el) el.scrollTop = el.scrollHeight
          opened = true
          emit('closed')
        } else play(false, () => emit('closed'))
      }, reduced ? 0 : FADE_MS)
    } else {
      fading.value = false
    }
  },
  // Also as it appears: the close button brings it back already "closing".
  { immediate: true },
)

const hintGone = ref(false)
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
    frames.length = ready.length = 0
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
  for (const img of frames) if (img) img.src = ''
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
      <svg v-if="scrolls" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
      {{ scrolls ? labels.scrollToOpen : labels.tapToOpen }}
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
.sequence.fading { opacity: 0; }
.scroller {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}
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
  animation: hint-pulse 2.4s ease-in-out infinite;
  transition: opacity 0.4s ease;
}
.hint svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.hint.gone { opacity: 0; animation: none; }
@keyframes hint-pulse {
  50% { opacity: 0.55; }
}
@media (prefers-reduced-motion: reduce) {
  .sequence { transition: none; }
  .hint { animation: none; }
}
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useGuestWishes } from '@/invite/guestWishes'
import type { InviteLabels } from '@/invite/labels'
import { safeWish } from '@/invite/richtext'
import { timeAgo } from '@/invite/timeAgo'

/**
 * The approved wishes, at the very bottom of the invitation: a carousel of cards (the name, the wish, how long
 * ago), newest first, one at a time with the next one peeking. It moves on by itself every few seconds (not under
 * reduced motion, not while off screen or the page is hidden), and rests for a while after the guest swipes or
 * touches it; after the last it goes back to the first, and near the end the next page comes.
 * InviteCard shows it once there is an approved wish.
 */
const props = defineProps<{ slug: string; labels: InviteLabels; language: 'km' | 'en' }>()

const store = useGuestWishes(props.slug)
store.start()
const { wishes, more } = store

// "5 minutes ago", kept current.
const now = ref(Date.now())
const ago = (iso: string) => timeAgo(iso, now.value, props.language)

const track = ref<HTMLElement | null>(null)
const current = ref(0)
const AUTO_MS = 5000
const REST_MS = 9000

function cards() {
  return Array.from(track.value?.children ?? []) as HTMLElement[]
}
// The card nearest the track's start.
function onScroll() {
  const list = cards()
  if (!track.value || !list.length) return
  const left = track.value.scrollLeft
  let best = 0
  list.forEach((card, i) => {
    if (Math.abs(card.offsetLeft - list[0].offsetLeft - left) < Math.abs(list[best].offsetLeft - list[0].offsetLeft - left)) best = i
  })
  // Scrolled to the end: the last card counts as reached, though a short one can't come to the start.
  if (left >= track.value.scrollWidth - track.value.clientWidth - 2) best = list.length - 1
  current.value = best
  if (more.value && best >= wishes.value.length - 3) void store.load(true)
}
function go(i: number) {
  const list = cards()
  if (!track.value || !list[i]) return
  track.value.scrollTo({ left: list[i].offsetLeft - list[0].offsetLeft, behavior: reduced ? 'auto' : 'smooth' })
}

// Moving on by itself.
const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
let restUntil = 0
let onScreen = false
const rest = () => (restUntil = Date.now() + REST_MS)
function tick() {
  now.value = Date.now()
  if (reduced || !onScreen || document.hidden || Date.now() < restUntil || wishes.value.length < 2) return
  go(current.value + 1 < wishes.value.length ? current.value + 1 : 0)
}

let timer = 0
let seen: IntersectionObserver | null = null
onMounted(() => {
  timer = window.setInterval(tick, AUTO_MS)
  if (typeof IntersectionObserver !== 'undefined' && track.value) {
    seen = new IntersectionObserver(([entry]) => (onScreen = entry.isIntersecting), { threshold: 0.5 })
    seen.observe(track.value)
  }
})
onBeforeUnmount(() => {
  clearInterval(timer)
  seen?.disconnect()
})

// Dots for a few; past that, "3 / 20".
const DOTS = 8
const position = computed(() => `${current.value + 1} / ${wishes.value.length}${more.value ? '+' : ''}`)
</script>

<template>
  <div class="carousel">
    <div ref="track" class="track" tabindex="0" :aria-label="labels.wishWallTitle" @scroll.passive="onScroll" @pointerdown="rest" @wheel.passive="rest" @keydown="rest" @focusin="rest">
      <article v-for="wish in wishes" :key="wish.id" class="wish-card">
        <header class="head">
          <span class="name">{{ wish.name || labels.wishAnonymous }}</span>
          <time class="when" :datetime="wish.created_at">{{ ago(wish.created_at) }}</time>
        </header>
        <!-- Sanitised by the server, and again here (safeWish) before it is shown as HTML. -->
        <div class="body" v-html="safeWish(wish.body)" />
      </article>
    </div>
    <div v-if="wishes.length > 1" class="where">
      <template v-if="wishes.length <= DOTS && !more">
        <button
          v-for="(wish, i) in wishes"
          :key="wish.id"
          type="button"
          class="dot"
          :class="{ on: i === current }"
          :aria-label="`${i + 1} / ${wishes.length}`"
          :aria-current="i === current"
          @click="rest(), go(i)"
        />
      </template>
      <span v-else class="count">{{ position }}</span>
    </div>
  </div>
</template>

<style scoped>
.carousel { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; }
/* Each card as wide as its wish, up to the full width; swiped, each snaps into place. */
.track {
  display: flex;
  gap: 12px;
  align-items: center;
  width: 100%;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  padding: 4px 0;
}
.track::-webkit-scrollbar { display: none; }
.track:focus-visible { outline: 2px solid var(--gold); outline-offset: 4px; }
/* (Not .card: that is the app's own panel style.) */
.wish-card {
  flex: 0 0 auto;
  width: fit-content;
  min-width: min(180px, 100%);
  max-width: 100%;
  box-sizing: border-box;
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--paper) 60%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gold) 35%, transparent);
  text-align: start;
  line-height: 1.6;
}
/* A few short wishes that fit side by side sit centred. */
.wish-card:first-child { margin-inline-start: auto; }
.wish-card:last-child { margin-inline-end: auto; }
.head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.name { font-weight: 600; color: var(--gold); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.when { flex: none; font-size: 0.78em; opacity: 0.7; }
.body { overflow-wrap: anywhere; }
.body :deep(p) { margin: 0; }
.body :deep(ul), .body :deep(ol) { margin: 0.2em 0; padding-inline-start: 1.4em; }
.where { display: flex; align-items: center; gap: 6px; min-height: 12px; }
.dot {
  width: 8px;
  height: 8px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  corner-shape: round;
  background: color-mix(in srgb, var(--gold) 30%, transparent);
  cursor: pointer;
  transition: width 0.25s ease, background 0.25s ease;
}
.dot.on { width: 20px; border-radius: 999px; background: var(--gold); }
.count { font-size: 0.8em; opacity: 0.75; }
@media (prefers-reduced-motion: reduce) {
  .dot { transition: none; }
}
</style>

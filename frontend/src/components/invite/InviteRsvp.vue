<script setup lang="ts">
import { computed, ref } from 'vue'
import { guestApi } from '@/api/endpoints'
import { MAX_RSVP } from '@/invite/config'
import { guestName, offerGuestName, rememberGuestName } from '@/invite/guestName'
import type { InviteLabels } from '@/invite/labels'
import InviteGuestName from './InviteGuestName.vue'

/**
 * The RSVP: a name (optional, shared by the invitation's forms: InviteGuestName) and how many are coming, on a slider from 0
 * (can't come) to MAX_RSVP, with one little person per head popping in and out as it slides. The reply's token
 * stays in this browser, so the guest sees their reply when they come back and can change it. Without `slug`
 * (the designer's preview) it shows but sends nothing.
 */
const props = defineProps<{ slug: string | null; labels: InviteLabels; linkName: string; hideName?: boolean }>()

const KEY = (slug: string) => `wms.rsvp.${slug}`
type Saved = { token: string; name: string; count: number }
function saved(): Saved | null {
  if (!props.slug) return null
  try {
    return JSON.parse(localStorage.getItem(KEY(props.slug)) ?? 'null') as Saved | null
  } catch {
    return null
  }
}

const reply = ref<Saved | null>(saved())
if (reply.value?.name) offerGuestName(reply.value.name)
const count = ref(reply.value?.count ?? 1)
const sending = ref(false)
const failed = ref(false)
const thanked = ref(false)

const people = computed(() => Array.from({ length: count.value }, (_, i) => i))
const changed = computed(() => !reply.value || reply.value.count !== count.value || reply.value.name !== guestName.value.trim())
const countLabel = computed(() => (count.value === 0 ? props.labels.rsvpCantCome : (count.value === 1 ? props.labels.rsvpPerson : props.labels.rsvpPeople).replace('{n}', String(count.value))))

/*
 * The slider on a phone: the whole row is the handle, not only the knob. A finger drawn sideways anywhere on it
 * sets the count as it goes, one drawn up or down still scrolls the page (touch-action: pan-y; the browser then
 * cancels it here), and a tap sets the count where it lands. A mouse sets it at once and drags. The range input
 * stays for the keyboard and screen readers.
 */
const range = ref<HTMLInputElement | null>(null)
const THUMB = 26 // the knob's width: its centre runs from THUMB/2 to the track's width less THUMB/2
let held: { id: number; x: number; y: number; moving: boolean } | null = null
function countAt(x: number) {
  const box = range.value!.getBoundingClientRect()
  const along = (x - box.left - THUMB / 2) / Math.max(1, box.width - THUMB)
  return Math.round(Math.min(1, Math.max(0, along)) * MAX_RSVP)
}
function press(event: PointerEvent) {
  if (event.button !== 0 || !range.value) return
  held = { id: event.pointerId, x: event.clientX, y: event.clientY, moving: event.pointerType !== 'touch' }
  range.value.focus({ preventScroll: true })
  if (held.moving) {
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    count.value = countAt(event.clientX)
  }
}
function drag(event: PointerEvent) {
  if (!held || event.pointerId !== held.id) return
  // A finger: sideways past a few pixels takes it (up or down, the browser scrolls and cancels it).
  if (!held.moving && Math.abs(event.clientX - held.x) > 4 && Math.abs(event.clientX - held.x) > Math.abs(event.clientY - held.y)) {
    held.moving = true
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  if (held.moving) count.value = countAt(event.clientX)
}
function release(event: PointerEvent) {
  if (!held || event.pointerId !== held.id) return
  // A drag: where it ended. A tap (the finger barely moved): where it landed. Anything else was the page
  // scrolling (not every browser cancels the pointer when it does).
  const tap = Math.hypot(event.clientX - held.x, event.clientY - held.y) < 10
  if (held.moving || tap) count.value = countAt(event.clientX)
  held = null
}
function cancel() {
  held = null
}

async function send() {
  if (!props.slug || sending.value) return
  sending.value = true
  failed.value = false
  try {
    const result = await guestApi.rsvp(props.slug, { name: guestName.value.trim(), count: count.value, token: reply.value?.token })
    reply.value = result
    rememberGuestName(result.name)
    thanked.value = true
    try {
      localStorage.setItem(KEY(props.slug), JSON.stringify(result))
    } catch {
      // private browsing: the reply is sent, only not remembered here
    }
  } catch {
    failed.value = true
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="rsvp">
    <p class="hint">{{ labels.rsvpHint }}</p>
    <!-- One little person per head; 0: an empty seat. -->
    <div class="people" :class="{ none: count === 0 }" aria-hidden="true">
      <TransitionGroup name="pop">
        <svg v-for="i in people" :key="i" class="person" viewBox="0 0 24 32" :style="{ '--i': i }">
          <circle cx="12" cy="7" r="5.5" />
          <path d="M2 31c0-7.5 4.5-13 10-13s10 5.5 10 13z" />
        </svg>
      </TransitionGroup>
      <svg v-if="count === 0" class="person empty" viewBox="0 0 24 32">
        <circle cx="12" cy="7" r="5.5" />
        <path d="M2 31c0-7.5 4.5-13 10-13s10 5.5 10 13z" />
      </svg>
    </div>
    <p class="count" aria-live="polite">{{ countLabel }}</p>
    <label class="slider" @pointerdown="press" @pointermove="drag" @pointerup="release" @pointercancel="cancel" @mousedown.prevent @click.prevent>
      <span class="sr-only">{{ labels.rsvpCount }}</span>
      <input ref="range" v-model.number="count" type="range" min="0" :max="MAX_RSVP" step="1" :style="{ '--fill': `${(count / MAX_RSVP) * 100}%` }" />
    </label>
    <InviteGuestName v-if="!hideName" :labels="labels" :from-link="linkName" />
    <button type="button" class="send" :disabled="!slug || sending || !changed" @click="send">
      {{ reply ? labels.rsvpChange : labels.rsvpSend }}
    </button>
    <p v-if="!slug" class="note">{{ labels.previewOnly }}</p>
    <p v-else-if="failed" class="note error">{{ labels.sendFailed }}</p>
    <p v-else-if="thanked && !changed" class="note">{{ labels.rsvpThanks }}</p>
  </div>
</template>

<style scoped>
.rsvp { display: flex; flex-direction: column; align-items: center; gap: 12px; width: 100%; max-width: 26em; }
.hint { margin: 0; }
.people { position: relative; display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-end; gap: 4px; min-height: 44px; width: 100%; }
.person { width: 26px; height: 36px; fill: var(--gold); flex: none; transform-origin: 50% 100%; }
.person.empty { fill: none; stroke: var(--gold); stroke-width: 1.5; stroke-dasharray: 3 2; opacity: 0.6; }
/* A person pops up with a little spring, and shrinks away; the others glide to make room. */
.pop-enter-active { transition: transform 0.45s cubic-bezier(0.34, 1.7, 0.64, 1), opacity 0.2s ease; }
.pop-leave-active { transition: transform 0.25s ease-in, opacity 0.25s ease-in; position: absolute; }
.pop-enter-from { transform: translateY(10px) scale(0.2); opacity: 0; }
.pop-leave-to { transform: scale(0.2); opacity: 0; }
.pop-move { transition: transform 0.3s ease; }
.count { margin: 0; font-weight: 600; font-size: 1.1em; }
.slider { width: 100%; }
/* A thin track (the app's own input styles undone: padding, border, height). */
/* The row is the handle (see press/drag): tall enough for a thumb, sideways drags only (up/down scrolls). */
.slider { display: block; padding: 18px 0; touch-action: pan-y; cursor: pointer; user-select: none; -webkit-user-select: none; }
.slider input {
  display: block;
  pointer-events: none; /* the row handles the pointer */
  width: 100%;
  appearance: none;
  height: 6px;
  min-height: 0;
  margin: 0;
  padding: 0;
  border: 0;
  box-shadow: none;
  border-radius: 999px; corner-shape: round;
  background: linear-gradient(to right, var(--gold) var(--fill), color-mix(in srgb, var(--gold) 25%, transparent) var(--fill));
  outline: none;
}
.slider input:focus-visible { outline: 2px solid var(--gold); outline-offset: 6px; border-radius: 999px; corner-shape: round; }
.slider input::-webkit-slider-thumb {
  appearance: none;
  width: 26px;
  height: 26px;
  border-radius: 50%; corner-shape: round;
  background: var(--paper);
  border: 3px solid var(--gold);
  box-shadow: 0 2px 6px rgb(0 0 0 / 0.2);
  cursor: grab;
}
.slider input::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; corner-shape: round; background: var(--paper); border: 3px solid var(--gold); cursor: grab; }
.send {
  font: inherit;
  font-weight: 600;
  color: var(--paper);
  background: var(--gold);
  border: 0;
  border-radius: 999px; corner-shape: round;
  padding: 10px 26px;
  cursor: pointer;
}
.send:disabled { opacity: 0.5; cursor: default; }
.note { margin: 0; font-size: 0.85em; opacity: 0.85; }
.note.error { color: #b3261e; opacity: 1; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media (prefers-reduced-motion: reduce) {
  .pop-enter-active, .pop-leave-active, .pop-move { transition: none; }
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { guestApi, type OwnPhoto } from '@/api/endpoints'
import { MAX_PHOTO_BYTES, PHOTO_BLUR_SIDE, PHOTO_DISPLAY_SIDE, PHOTO_THUMB_SIDE } from '@/invite/config'
import { convertPicture } from '@/invite/frames'
import { guestName, rememberGuestName } from '@/invite/guestName'
import { useGuestPhotos } from '@/invite/guestPhotos'
import type { InviteLabels } from '@/invite/labels'
import InviteGuestName from './InviteGuestName.vue'
import InvitePhotoDelete from './InvitePhotoDelete.vue'

/**
 * The photo hunter, where guests add photos: each is sent as taken (up to MAX_PHOTO_BYTES, so a full-resolution
 * photo from the newest phones fits; only the hosts download it) with a smaller copy drawn here, which is what
 * guests see. Several can be chosen at once (MAX_AT_ONCE). The guest's name goes with them (the name shared by the
 * invitation's forms), unless they post without it.
 *
 * Beside the add square: the guest's own photos while they wait for approval (a warning-coloured dashed border,
 * "Under review"), each of which they may delete. Approved, a photo moves to the row at the very bottom of the
 * invitation (InvitePhotoWall; the photos are shared through invite/guestPhotos.ts). Without `slug` (the
 * designer's preview) it sends nothing.
 */
const props = defineProps<{ slug: string | null; labels: InviteLabels; linkName: string; hideName?: boolean }>()
const emit = defineEmits<{ openPhoto: [photos: string[], index: number] }>()

const store = props.slug ? useGuestPhotos(props.slug) : null
store?.start()
const waiting = computed<OwnPhoto[]>(() => store?.waiting.value ?? [])

// Posting without a name: remembered in this browser.
const ANONYMOUS = 'wms.photoAnonymous'
const anonymous = ref(readSetting(ANONYMOUS) === '1')
watch(anonymous, (on) => writeSetting(ANONYMOUS, on ? '1' : null))
function readSetting(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeSetting(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // private browsing: not remembered
  }
}

const input = ref<HTMLInputElement | null>(null)
// While sending: how far along (0–100), over every photo chosen.
const progress = ref<number | null>(null)
const message = ref<{ text: string; error: boolean } | null>(null)
const MAX_AT_ONCE = 20

async function upload(event: Event) {
  const chosen = Array.from((event.target as HTMLInputElement).files ?? [])
  const files = chosen.slice(0, MAX_AT_ONCE)
  ;(event.target as HTMLInputElement).value = ''
  if (!props.slug || !store || !files.length || progress.value != null) return
  message.value = null
  const name = anonymous.value ? '' : guestName.value.trim()
  if (name) rememberGuestName(name)
  progress.value = 0
  let sent = 0
  let problem: string | null = chosen.length > MAX_AT_ONCE ? props.labels.photoAtOnce.replace('{n}', String(MAX_AT_ONCE)) : null
  for (const [i, file] of files.entries()) {
    if (file.size > MAX_PHOTO_BYTES) {
      problem = props.labels.photoTooBig.replace('{n}', String(MAX_PHOTO_BYTES / (1024 * 1024)))
      continue
    }
    let display, thumb, blur
    try {
      // Drawn upright (the photo's own rotation applied), without its metadata. A HEIC photo only where the
      // browser reads HEIC (Safari, which mostly hands over a JPEG anyway). The grid's copy and the tiny blurred
      // one are drawn from that (much quicker than from the photo as taken).
      display = await convertPicture(file, { maxSide: PHOTO_DISPLAY_SIDE })
      thumb = await convertPicture(display.blob, { maxSide: PHOTO_THUMB_SIDE })
      blur = await dataUrl((await convertPicture(display.blob, { maxSide: PHOTO_BLUR_SIDE })).blob)
    } catch {
      problem = props.labels.photoUnreadable
      continue
    }
    try {
      const photo = await guestApi.sendPhoto(
        props.slug,
        { original: file, display: display.blob, thumb: thumb.blob, blur, width: display.width, height: display.height, name },
        (fraction) => (progress.value = Math.round(((i + fraction) / files.length) * 100)),
      )
      store.sent(photo) // shown here at once, under review
      sent++
    } catch {
      problem = props.labels.sendFailed
    }
  }
  progress.value = null
  message.value = problem ? { text: problem, error: true } : sent ? { text: props.labels.photoThanks, error: false } : null
  if (problem && sent) message.value = { text: `${props.labels.photoThanks} ${problem}`, error: true }
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function remove(id: number) {
  if (store && !(await store.remove(id))) message.value = { text: props.labels.sendFailed, error: true }
}
const open = (i: number) => emit('openPhoto', waiting.value.map((p) => p.url), i)
</script>

<template>
  <div class="photos">
    <p class="hint">{{ labels.photosHint }}</p>
    <div class="who">
      <InviteGuestName v-if="!hideName" :labels="labels" :from-link="linkName" />
      <label class="anonymous">
        <input v-model="anonymous" type="checkbox" role="switch" />
        <span class="switch" aria-hidden="true" />
        {{ labels.photoAnonymous }}
      </label>
    </div>
    <!-- Adding photos, and the guest's own photos while they wait for approval. -->
    <div class="grid">
      <button
        type="button"
        class="add"
        :disabled="!slug || progress != null"
        :aria-label="progress != null ? labels.photoUploading.replace('{n}', String(progress)) : labels.photoUpload"
        @click="input?.click()"
      >
        <template v-if="progress != null">
          <svg class="ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15.5" class="track" />
            <circle cx="18" cy="18" r="15.5" class="done" pathLength="100" :stroke-dasharray="`${progress} 100`" />
          </svg>
          <span class="label">{{ labels.photoUploading.replace('{n}', String(progress)) }}</span>
        </template>
        <template v-else>
          <svg class="camera" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l2-2.5h6L17 7h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zm8 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" /></svg>
          <span class="label">{{ labels.photoUpload }}</span>
        </template>
      </button>
      <div v-for="(photo, i) in waiting" :key="photo.id" class="cell waiting">
        <button type="button" class="thumb" @click="open(i)">
          <img :src="photo.thumb" alt="" loading="lazy" />
          <span class="review">{{ labels.photoReview }}</span>
        </button>
        <InvitePhotoDelete :labels="labels" @remove="remove(photo.id)" />
      </div>
    </div>
    <input ref="input" type="file" accept="image/*" multiple hidden @change="upload" />
    <p v-if="!slug" class="note">{{ labels.previewOnly }}</p>
    <p v-else-if="message" class="note" :class="{ error: message.error }">{{ message.text }}</p>
  </div>
</template>

<style scoped>
.photos { display: flex; flex-direction: column; align-items: center; gap: 14px; width: 100%; }
.hint { margin: 0; }
.who { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; max-width: 26em; }
/* Posting without a name: a small switch. */
/* (The app's labels are columns: this one is a row.) */
.anonymous { position: relative; display: inline-flex; flex-direction: row; align-items: center; gap: 10px; font-size: 0.9em; font-weight: inherit; cursor: pointer; }
.anonymous input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.switch {
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: 38px;
  height: 22px;
  border-radius: 999px; corner-shape: round;
  background: color-mix(in srgb, var(--gold) 25%, transparent);
  transition: background 0.2s ease;
}
.switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%; corner-shape: round;
  background: #fff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
  transition: transform 0.2s ease;
}
.anonymous input:checked + .switch { background: var(--gold); }
.anonymous input:checked + .switch::after { transform: translateX(16px); }
.anonymous input:focus-visible + .switch { outline: 2px solid var(--gold); outline-offset: 2px; }
.grid { display: grid; width: 100%; gap: 6px; grid-template-columns: repeat(3, 1fr); }
/* The add square: the same size as a photo. */
.add {
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px;
  font: inherit;
  font-size: 0.8em;
  font-weight: 600;
  line-height: 1.2;
  color: var(--gold);
  background: color-mix(in srgb, var(--gold) 10%, transparent);
  border: 1.5px dashed var(--gold);
  border-radius: var(--r-sm, 8px);
  cursor: pointer;
}
.add:disabled { cursor: default; }
.add:not(:disabled):hover { background: color-mix(in srgb, var(--gold) 18%, transparent); }
.camera { width: 30%; max-width: 40px; fill: currentColor; }
.ring { width: 44%; max-width: 56px; transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 3; }
.ring .track { stroke: color-mix(in srgb, var(--gold) 25%, transparent); }
.ring .done { stroke: var(--gold); stroke-linecap: round; transition: stroke-dasharray 0.2s ease; }
.cell { position: relative; aspect-ratio: 1; }
.thumb { position: relative; width: 100%; height: 100%; padding: 0; border: 0; background: none; border-radius: var(--r-sm, 8px); overflow: hidden; cursor: zoom-in; display: block; }
/* Under review: a warning-coloured dashed border, dimmed a little, with a tag. */
.photos { --warn: #e8a317; }
.cell.waiting img { opacity: 0.6; }
.cell.waiting .thumb { outline: 2px dashed var(--warn); outline-offset: -2px; }
/* Along the bottom: under review. */
.review {
  position: absolute;
  inset: auto 0 0;
  padding: 3px 4px;
  font-size: 0.68em;
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
  color: #241a00;
  background: color-mix(in srgb, var(--warn) 92%, transparent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.note { margin: 0; font-size: 0.85em; opacity: 0.85; }
.note.error { color: #b3261e; opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .switch, .switch::after, .ring .done { transition: none; }
}
</style>

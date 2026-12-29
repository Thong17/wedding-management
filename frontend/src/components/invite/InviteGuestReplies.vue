<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { guestRepliesApi, invitesApi, type ModeratedPhoto, type ModeratedWish, type RsvpSummary } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import AppIcon from '@/components/AppIcon.vue'
import { withDefaults as fillDefaults, type InviteFeatures } from '@/invite/config'
import { safeWish } from '@/invite/richtext'
import { confirmDialog } from '@/utils/confirmDialog'
import { toast } from '@/utils/toast'

/**
 * The event's Guest replies tab: what guests sent through the invitation's functions. The RSVP's replies
 * and how many are coming; wishes and photos waiting for approval (shown on the invitation once approved) and
 * those approved, each to approve, hide again or delete; a photo's original (as the guest took it) to download.
 * Loaded when first shown (`active`: its tab opened), and again with Refresh; `waiting` tells the tab how many wait
 * for approval. Which functions are on comes from the invitation's saved draft.
 */
const props = defineProps<{ eventId: number; active: boolean }>()
const emit = defineEmits<{ waiting: [count: number] }>()
const { t } = useI18n()

type Tab = 'rsvp' | 'wishes' | 'photos'
const features = ref<InviteFeatures | null>(null)
const tabs = computed(() => (['rsvp', 'wishes', 'photos'] as Tab[]).filter((key) => features.value?.[key].enabled || has(key)))
const tab = ref<Tab>('rsvp')
const shownTab = computed<Tab | null>(() => (tabs.value.includes(tab.value) ? tab.value : (tabs.value[0] ?? null)))

const rsvps = ref<RsvpSummary | null>(null)
const wishes = ref<ModeratedWish[]>([])
const photos = ref<ModeratedPhoto[]>([])
const loading = ref(false)
const loaded = ref(false)
// Shown even with the function switched off, while it still has what guests sent.
const has = (key: Tab) => (key === 'rsvp' ? !!rsvps.value?.replies : key === 'wishes' ? wishes.value.length > 0 : photos.value.length > 0)

async function load() {
  loading.value = true
  try {
    let invite
    ;[invite, rsvps.value, wishes.value, photos.value] = await Promise.all([
      invitesApi.get(props.eventId),
      guestRepliesApi.rsvps(props.eventId),
      guestRepliesApi.wishes(props.eventId),
      guestRepliesApi.photos(props.eventId),
    ])
    features.value = fillDefaults(invite.draft).features
    loaded.value = true
  } catch (err) {
    toast(errorMessage(err) || t('invite.replies.loadFailed'), 'error')
  } finally {
    loading.value = false
  }
}
watch(
  () => props.active,
  (active) => {
    if (active && !loaded.value && !loading.value) void load()
  },
  { immediate: true },
)

const waitingWishes = computed(() => wishes.value.filter((w) => !w.approved))
const approvedWishes = computed(() => wishes.value.filter((w) => w.approved))
const waitingPhotos = computed(() => photos.value.filter((p) => !p.approved))
const approvedPhotos = computed(() => photos.value.filter((p) => p.approved))
const waiting = computed(() => waitingWishes.value.length + waitingPhotos.value.length)
watch(waiting, (n) => emit('waiting', n))

async function setWish(wish: ModeratedWish, approved: boolean) {
  try {
    const saved = await guestRepliesApi.approveWish(props.eventId, wish.id, approved)
    wishes.value = wishes.value.map((w) => (w.id === wish.id ? saved : w))
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}
async function removeWish(wish: ModeratedWish) {
  if (!(await confirmDialog({ message: t('invite.replies.removeWish'), confirmText: t('invite.replies.remove'), danger: true }))) return
  try {
    await guestRepliesApi.removeWish(props.eventId, wish.id)
    wishes.value = wishes.value.filter((w) => w.id !== wish.id)
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}
async function setPhoto(photo: ModeratedPhoto, approved: boolean) {
  try {
    const saved = await guestRepliesApi.approvePhoto(props.eventId, photo.id, approved)
    photos.value = photos.value.map((p) => (p.id === photo.id ? saved : p))
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}
async function removePhoto(photo: ModeratedPhoto) {
  if (!(await confirmDialog({ message: t('invite.replies.removePhoto'), confirmText: t('invite.replies.remove'), danger: true }))) return
  try {
    await guestRepliesApi.removePhoto(props.eventId, photo.id)
    photos.value = photos.value.filter((p) => p.id !== photo.id)
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}
async function removeRsvp(id: number) {
  if (!(await confirmDialog({ message: t('invite.replies.removeRsvp'), confirmText: t('invite.replies.remove'), danger: true }))) return
  try {
    await guestRepliesApi.removeRsvp(props.eventId, id)
    await load()
  } catch (err) {
    toast(errorMessage(err), 'error')
  }
}
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif' }
const downloading = ref<number | null>(null)
async function download(photo: ModeratedPhoto) {
  downloading.value = photo.id
  try {
    const blob = await guestRepliesApi.original(props.eventId, photo.id)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `photo-${photo.id}${photo.name ? `-${photo.name.replace(/[^\p{L}\p{N}]+/gu, '-')}` : ''}.${EXT[photo.original_type] ?? 'jpg'}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    downloading.value = null
  }
}
const when = (iso: string) => new Date(iso).toLocaleString()
</script>

<template>
    <div class="stack">
      <div class="top">
        <div v-if="tabs.length" class="tabs" role="tablist">
          <button v-for="key in tabs" :key="key" type="button" role="tab" :aria-selected="shownTab === key" :class="{ active: shownTab === key }" @click="tab = key">
            {{ t(`invite.replies.${key}`) }}
            <span v-if="key === 'wishes' && waitingWishes.length" class="badge">{{ waitingWishes.length }}</span>
            <span v-if="key === 'photos' && waitingPhotos.length" class="badge">{{ waitingPhotos.length }}</span>
          </button>
        </div>
        <button type="button" class="btn-small" :disabled="loading" @click="load"><AppIcon name="replay" :size="14" />{{ t('invite.replies.refresh') }}</button>
      </div>

      <!-- RSVP -->
      <template v-if="shownTab === 'rsvp' && rsvps">
        <p class="totals">
          <strong>{{ t('invite.replies.coming', { n: rsvps.coming }) }}</strong>
          · {{ t('invite.replies.declined', { n: rsvps.declined }) }} · {{ t('invite.replies.repliesCount', { n: rsvps.replies }) }}
        </p>
        <ul v-if="rsvps.results.length" class="list">
          <li v-for="reply in rsvps.results" :key="reply.id" class="rsvp">
            <span class="grow">{{ reply.name || t('invite.replies.noName') }}</span>
            <span :class="{ muted: reply.count === 0 }">{{ reply.count === 0 ? t('invite.replies.cantCome') : t('invite.replies.people', { n: reply.count }) }}</span>
            <span class="muted small">{{ when(reply.updated_at) }}</span>
            <button type="button" class="btn-icon" :aria-label="t('invite.replies.remove')" @click="removeRsvp(reply.id)"><AppIcon name="trash" :size="14" /></button>
          </li>
        </ul>
        <p v-else class="muted small">{{ t('invite.replies.noRsvps') }}</p>
      </template>

      <!-- Wishes -->
      <template v-if="shownTab === 'wishes'">
        <p v-if="!wishes.length && loaded" class="muted small">{{ t('invite.replies.noWishes') }}</p>
        <template v-for="group in [{ key: 'waiting', list: waitingWishes }, { key: 'approved', list: approvedWishes }]" :key="group.key">
          <template v-if="group.list.length">
            <h4>{{ t(`invite.replies.${group.key}`, { n: group.list.length }) }}</h4>
            <ul class="list">
              <li v-for="wish in group.list" :key="wish.id" class="wish">
                <!-- Sanitised by the server, and again before it is shown. -->
                <!-- eslint-disable-next-line vue/no-v-html -->
                <div class="body" v-html="safeWish(wish.body)" />
                <div class="meta">
                  <span class="muted small grow">{{ wish.name || t('invite.replies.noName') }} · {{ when(wish.created_at) }}</span>
                  <button v-if="!wish.approved" type="button" class="btn-small btn-primary" @click="setWish(wish, true)"><AppIcon name="check" :size="14" />{{ t('invite.replies.approve') }}</button>
                  <button v-else type="button" class="btn-small" @click="setWish(wish, false)"><AppIcon name="eye" :size="14" />{{ t('invite.replies.hide') }}</button>
                  <button type="button" class="btn-icon" :aria-label="t('invite.replies.remove')" @click="removeWish(wish)"><AppIcon name="trash" :size="14" /></button>
                </div>
              </li>
            </ul>
          </template>
        </template>
      </template>

      <!-- Photos -->
      <template v-if="shownTab === 'photos'">
        <p v-if="!photos.length && loaded" class="muted small">{{ t('invite.replies.noPhotos') }}</p>
        <template v-for="group in [{ key: 'waiting', list: waitingPhotos }, { key: 'approved', list: approvedPhotos }]" :key="group.key">
          <template v-if="group.list.length">
            <h4>{{ t(`invite.replies.${group.key}`, { n: group.list.length }) }}</h4>
            <div class="photos">
              <figure v-for="photo in group.list" :key="photo.id" class="photo">
                <div class="shot">
                  <a :href="photo.url" target="_blank" rel="noopener"><img :src="photo.url" alt="" loading="lazy" /></a>
                  <button type="button" class="remove" :aria-label="t('invite.replies.remove')" :title="t('invite.replies.remove')" @click="removePhoto(photo)"><AppIcon name="trash" :size="14" /></button>
                </div>
                <figcaption class="muted small">{{ photo.name || t('invite.replies.noName') }}</figcaption>
                <div class="actions">
                  <button v-if="!photo.approved" type="button" class="btn-small btn-primary" @click="setPhoto(photo, true)"><AppIcon name="check" :size="14" />{{ t('invite.replies.approve') }}</button>
                  <button v-else type="button" class="btn-small" @click="setPhoto(photo, false)"><AppIcon name="eye" :size="14" />{{ t('invite.replies.hide') }}</button>
                  <button type="button" class="btn-icon" :aria-label="t('invite.replies.download')" :title="t('invite.replies.download')" :disabled="downloading === photo.id" @click="download(photo)"><AppIcon name="download" :size="14" /></button>
                </div>
              </figure>
            </div>
          </template>
        </template>
      </template>
    </div>
</template>

<style scoped>
.badge { display: inline-block; min-width: 1.6em; padding: 0 6px; margin-inline-start: 6px; border-radius: 999px; background: var(--c-danger); color: #fff; font-size: 0.75em; line-height: 1.6; text-align: center; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.tabs { display: flex; gap: 4px; }
.totals { margin: 0; }
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.rsvp { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 8px; background: var(--c-bg); }
.grow { flex: 1; min-width: 0; }
.wish { padding: 8px 10px; border-radius: 8px; background: var(--c-bg); display: flex; flex-direction: column; gap: 6px; }
.wish .body { line-height: 1.5; overflow-wrap: anywhere; }
.wish .body :deep(p) { margin: 0; }
.wish .body :deep(ul), .wish .body :deep(ol) { margin: 0.2em 0; padding-inline-start: 1.4em; }
.meta, .actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
h4 { margin: 4px 0 0; font-size: 0.9em; }
.photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.photo { margin: 0; display: flex; flex-direction: column; gap: 4px; }
.photo img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; display: block; }
/* Delete sits on the photo's top-right corner. */
.shot { position: relative; }
.remove {
  position: absolute;
  top: 6px;
  inset-inline-end: 6px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  corner-shape: round;
  background: rgb(0 0 0 / 55%);
  color: #fff;
  cursor: pointer;
  backdrop-filter: blur(4px);
}
.remove:hover { background: var(--c-danger); }
.remove:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.photo figcaption { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

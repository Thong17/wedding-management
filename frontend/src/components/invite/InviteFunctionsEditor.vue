<script setup lang="ts">
import QRCode from 'qrcode'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { invitesApi } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import AppIcon from '@/components/AppIcon.vue'
import { FEATURES, MAX_OUTFITS, type Feature, type InviteFeatures, type InviteImages } from '@/invite/config'
import { copyText } from '@/utils/clipboard'
import { resizeImage } from '@/utils/resizeImage'
import { toast } from '@/utils/toast'
import InviteImagePicker from './InviteImagePicker.vue'

/**
 * The designer's Functions section: the blocks guests use on the invitation (RSVP, outfit colours, wishes, the
 * photo hunter), each switched on or off, in the order shown (▲▼). The outfit's items are edited here (a colour,
 * an optional photo, a title in each language), and the photo hunter gives the QR code to print, which opens
 * the published invitation straight at the photo upload.
 */
const features = defineModel<InviteFeatures>({ required: true })
const props = defineProps<{
  eventId: number
  images: InviteImages
  /** The published invitation's link, else null. */
  publicUrl: string | null
}>()
const emit = defineEmits<{ uploaded: [id: number, url: string] }>()
const { t } = useI18n()

function move(i: number, by: -1 | 1) {
  const order = [...features.value.order]
  const j = i + by
  if (j < 0 || j >= order.length) return
  ;[order[i], order[j]] = [order[j], order[i]]
  features.value.order = order
}
const label = (key: Feature) => t(`invite.functions.${key}`)

// The outfit's items.
const items = computed(() => features.value.outfit.items)
function addOutfit() {
  if (items.value.length >= MAX_OUTFITS) return
  features.value.outfit.items = [...items.value, { color: '#c9a14a', image: null, title_km: '', title_en: '' }]
}
function removeOutfit(i: number) {
  features.value.outfit.items = items.value.filter((_, k) => k !== i)
}
function moveOutfit(i: number, by: -1 | 1) {
  const list = [...items.value]
  const j = i + by
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
  features.value.outfit.items = list
}
const uploading = ref<number | null>(null)
async function pickPhoto(i: number, file: File) {
  uploading.value = i
  try {
    const blob = await resizeImage(file, { maxSide: 1400 }).catch(() => {
      throw new Error(t('invite.unreadable'))
    })
    const { id, url } = await invitesApi.uploadImage(props.eventId, blob)
    emit('uploaded', id, url)
    const item = features.value.outfit.items[i]
    if (item) item.image = id
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    uploading.value = null
  }
}
const imageUrl = (id: number | null) => (id != null ? props.images[String(id)] ?? null : null)
const missingTitle = computed(() => features.value.outfit.enabled && items.value.some((item) => !item.title_km.trim() && !item.title_en.trim()))

// The photo hunter's QR code: the published link with ?to=photos.
const photosUrl = computed(() => (props.publicUrl ? `${props.publicUrl}${props.publicUrl.includes('?') ? '&' : '?'}to=photos` : null))
const qrSvg = ref('')
watch(
  [photosUrl, () => features.value.photos.enabled],
  async ([url, on]) => {
    qrSvg.value = url && on ? await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : ''
  },
  { immediate: true },
)
async function downloadQr() {
  if (!photosUrl.value) return
  const png = await QRCode.toDataURL(photosUrl.value, { margin: 2, width: 1200, errorCorrectionLevel: 'M' })
  const a = document.createElement('a')
  a.href = png
  a.download = 'photo-upload-qr.png'
  a.click()
}
async function copyPhotosLink() {
  if (photosUrl.value && (await copyText(photosUrl.value))) toast(t('invite.copied'))
}
</script>

<template>
  <div class="functions">
    <p class="muted small">{{ t('invite.functions.hint') }}</p>
    <div v-for="(key, i) in features.order" :key="key" class="function" :class="{ on: features[key].enabled }">
      <div class="head">
        <label class="switch">
          <input v-model="features[key].enabled" type="checkbox" />
          <span>{{ label(key) }}</span>
        </label>
        <span class="order">
          <button type="button" class="btn-icon" :aria-label="t('invite.functions.moveUp')" :disabled="i === 0" @click="move(i, -1)"><AppIcon name="chevron-up" :size="14" /></button>
          <button type="button" class="btn-icon" :aria-label="t('invite.functions.moveDown')" :disabled="i === FEATURES.length - 1" @click="move(i, 1)"><AppIcon name="chevron-down" :size="14" /></button>
        </span>
      </div>

      <!-- The outfit: its items. -->
      <div v-if="key === 'outfit' && features.outfit.enabled" class="details">
        <p class="muted small">{{ t('invite.functions.outfitHint') }}</p>
        <div v-for="(item, n) in items" :key="n" class="outfit-item">
          <div class="item-head">
            <strong>{{ t('invite.functions.outfitN', { n: n + 1 }) }}</strong>
            <span class="order">
              <button type="button" class="btn-icon" :aria-label="t('invite.moveLeft')" :disabled="n === 0" @click="moveOutfit(n, -1)"><AppIcon name="chevron-up" :size="14" /></button>
              <button type="button" class="btn-icon" :aria-label="t('invite.moveRight')" :disabled="n === items.length - 1" @click="moveOutfit(n, 1)"><AppIcon name="chevron-down" :size="14" /></button>
              <button type="button" class="btn-icon" :aria-label="t('invite.functions.removeOutfit')" @click="removeOutfit(n)"><AppIcon name="trash" :size="14" /></button>
            </span>
          </div>
          <div class="item-body">
            <label class="color">
              {{ t('invite.functions.color') }}
              <span class="row"><input v-model="item.color" type="color" /><input v-model.lazy="item.color" class="hex" maxlength="7" /></span>
            </label>
            <InviteImagePicker
              :label="t('invite.functions.photo')"
              :url="imageUrl(item.image)"
              :busy="uploading === n"
              @pick="(f) => pickPhoto(n, f)"
              @clear="item.image = null"
            />
          </div>
          <div class="titles">
            <label>{{ t('invite.functions.titleKm') }} <input v-model="item.title_km" maxlength="60" :placeholder="item.title_en || t('invite.functions.titlePlaceholder')" /></label>
            <label>{{ t('invite.functions.titleEn') }} <input v-model="item.title_en" maxlength="60" :placeholder="item.title_km || t('invite.functions.titlePlaceholder')" /></label>
          </div>
        </div>
        <p v-if="missingTitle" class="small error">{{ t('invite.functions.needsTitle') }}</p>
        <button v-if="items.length < MAX_OUTFITS" type="button" class="btn-small" @click="addOutfit"><AppIcon name="plus" :size="14" />{{ t('invite.functions.addOutfit') }}</button>
      </div>

      <p v-if="(key === 'wishes' || key === 'photos') && features[key].enabled" class="details muted small">{{ t('invite.functions.moderatedHint') }}</p>

      <!-- The photo hunter: the QR code to print. -->
      <div v-if="key === 'photos' && features.photos.enabled" class="details qr">
        <template v-if="qrSvg">
          <strong class="small">{{ t('invite.functions.photosQr') }}</strong>
          <p class="muted small">{{ t('invite.functions.photosQrHint') }}</p>
          <div class="qr-row">
            <!-- eslint-disable-next-line vue/no-v-html -- made here by the qrcode library from our own link -->
            <span class="qr-code" v-html="qrSvg" />
            <span class="qr-actions">
              <button type="button" class="btn-small" @click="downloadQr"><AppIcon name="download" :size="14" />{{ t('invite.functions.downloadQr') }}</button>
              <button type="button" class="btn-small" @click="copyPhotosLink"><AppIcon name="copy" :size="14" />{{ t('invite.functions.copyLink') }}</button>
            </span>
          </div>
        </template>
        <p v-else class="muted small">{{ t('invite.functions.photosQrUnpublished') }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.functions { display: flex; flex-direction: column; gap: 8px; }
/* Each function: a shade darker than the card, no border, rounded like the card. */
.function { background: var(--c-bg); border-radius: var(--radius); padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; }
.head, .item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.switch { display: flex; flex-direction: row; align-items: center; gap: 8px; font-weight: 500; margin: 0; }
.switch input { width: auto; min-height: 0; }
.order { display: inline-flex; gap: 2px; flex: none; }
.details { display: flex; flex-direction: column; gap: 8px; margin: 0; }
/* An outfit item inside its (darker) row: the card's colour again. */
.outfit-item { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: var(--radius-md); background: var(--c-surface); }
/* The colour, then the photo on a line of its own. */
.item-body { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.titles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.color { display: flex; flex-direction: column; gap: 4px; }
.color .row { display: flex; gap: 6px; align-items: center; }
.color input[type='color'] { width: 40px; height: 34px; padding: 2px; }
.hex { width: 6.5em; font-family: ui-monospace, monospace; }
.error { color: var(--c-danger, #b3261e); margin: 0; }
.qr-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.qr-code { display: block; width: 132px; height: 132px; background: #fff; border-radius: 8px; padding: 4px; }
.qr-code :deep(svg) { width: 100%; height: 100%; display: block; }
.qr-actions { display: flex; flex-direction: column; gap: 6px; }
@media (max-width: 520px) {
  .titles { grid-template-columns: 1fr; }
}
</style>

<script setup lang="ts">
import axios from 'axios'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { openingsApi } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import type { ApiOpening } from '@/api/types'
import AppDialog from '@/components/AppDialog.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect from '@/components/AppSelect.vue'
import AppSkeleton from '@/components/AppSkeleton.vue'
import AppTooltip from '@/components/AppTooltip.vue'
import InvitationView from '@/components/invite/InvitationView.vue'
import InviteImagePicker from '@/components/invite/InviteImagePicker.vue'
import { withDefaults as fillDefaults } from '@/invite/config'
import { convertPicture, eachLimited, frameUrl, framesInOrder } from '@/invite/frames'
import { confirmDialog } from '@/utils/confirmDialog'
import { toast } from '@/utils/toast'

/**
 * Config → Opening animations (platform admin): the library of image-sequence openings every event's invite
 * designer can choose. A new one: its settings and the folder of frames exported from a video editor (each
 * frame converted here, in the browser, and uploaded a few at a time), its end scene (a background and the
 * left and right decorations that stay behind the invitation), a preview, then Finish to offer it.
 */
const { t } = useI18n()

const styles = ref<ApiOpening[]>([])
const loading = ref(true)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    styles.value = await openingsApi.list()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)
const firstFrame = (s: ApiOpening) => (s.frames_url ? frameUrl(s.frames_url, 0) : null)
const replace = (s: ApiOpening) => {
  styles.value = styles.value.some((x) => x.id === s.id) ? styles.value.map((x) => (x.id === s.id ? s : x)) : [s, ...styles.value]
  if (current.value?.id === s.id) current.value = s
}

// The dialog: a new animation (current null) or one from the list.
const dialogOpen = ref(false)
const current = ref<ApiOpening | null>(null)
const form = ref({ name: '', playback: 'scroll' as 'scroll' | 'autoplay', fps: 30, scroll_screens: 3, active: true })
const fieldErrors = ref<Record<string, string>>({})
const saving = ref(false)
const playbackOptions = computed(() => [
  { value: 'scroll', label: t('openings.playbackScroll') },
  { value: 'autoplay', label: t('openings.playbackAutoplay') },
])

function openDialog(style: ApiOpening | null) {
  current.value = style
  form.value = style
    ? { name: style.name, playback: style.playback, fps: style.fps, scroll_screens: style.scroll_screens, active: style.active }
    : { name: '', playback: 'scroll', fps: 30, scroll_screens: 3, active: true }
  picked.value = []
  done.clear()
  progress.value = null
  fieldErrors.value = {}
  previewing.value = false
  dialogOpen.value = true
}
function closeDialog(open: boolean) {
  if (open) return
  if (uploading.value && !window.confirm(t('openings.leaveUploading'))) return
  abort?.abort()
  dialogOpen.value = false
}

function showErrors(err: unknown) {
  if (axios.isAxiosError(err) && err.response?.status === 400 && err.response.data && typeof err.response.data === 'object') {
    const data = err.response.data as Record<string, unknown>
    fieldErrors.value = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)]))
    toast(Object.values(fieldErrors.value)[0] ?? errorMessage(err), 'error')
  } else toast(errorMessage(err), 'error')
}

const settings = () => ({
  name: form.value.name.trim(),
  playback: form.value.playback,
  fps: form.value.fps,
  scroll_screens: form.value.scroll_screens,
})

async function saveSettings() {
  if (!current.value) return
  saving.value = true
  fieldErrors.value = {}
  try {
    replace(await openingsApi.update(current.value.id, { ...settings(), active: form.value.active }))
    toast(t('openings.saved'))
  } catch (err) {
    showErrors(err)
  } finally {
    saving.value = false
  }
}

// Frames: a folder (or a selection) of pictures, in name order.
const picked = ref<File[]>([])
const folderInput = ref<HTMLInputElement | null>(null)
const filesInput = ref<HTMLInputElement | null>(null)
function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  picked.value = framesInOrder(input.files ?? [])
  input.value = ''
  done.clear()
  progress.value = null
  if (!picked.value.length) toast(t('openings.noFrames'), 'error')
}
const pickedBytes = computed(() => picked.value.reduce((sum, f) => sum + f.size, 0))
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)

// Converting and uploading, 4 at a time. Frames already sent are skipped when resumed after a failure.
const done = reactive(new Set<number>())
const progress = ref<{ done: number; total: number; bytes: number } | null>(null)
const uploading = ref(false)
let abort: AbortController | null = null
async function uploadFrames() {
  if (!picked.value.length || uploading.value) return
  const name = form.value.name.trim()
  if (!name) {
    fieldErrors.value = { name: t('openings.nameNeeded') }
    return
  }
  uploading.value = true
  abort = new AbortController()
  const signal = abort.signal
  try {
    // The first frame gives the size (and, through the browser, the format every frame then uses).
    const first = await convertPicture(picked.value[0]!)
    const shape = { frame_count: picked.value.length, width: first.width, height: first.height }
    let style = current.value
    if (!style) style = await openingsApi.create({ ...settings(), ...shape })
    else if (style.frame_count !== shape.frame_count || style.width !== shape.width || style.height !== shape.height)
      style = await openingsApi.update(style.id, { ...settings(), ...shape })
    replace(style)
    current.value = style
    const id = style.id
    const type = first.blob.type
    progress.value = { done: done.size, total: picked.value.length, bytes: progress.value?.bytes ?? 0 }
    await eachLimited(picked.value.length, 4, async (n) => {
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
      if (done.has(n)) return
      const { blob } = n === 0 ? first : await convertPicture(picked.value[n]!, { as: type })
      await openingsApi.uploadFrame(id, n, blob, signal)
      done.add(n)
      progress.value = { done: done.size, total: picked.value.length, bytes: progress.value!.bytes + blob.size }
    })
    // Frames now on the server (and their address): the preview can play them.
    await refreshCurrent()
    toast(t('openings.framesUploaded', { n: picked.value.length }))
  } catch (err) {
    if (signal.aborted) toast(t('openings.cancelled'), 'info')
    else showErrors(err)
  } finally {
    uploading.value = false
    abort = null
  }
}
function cancelUpload() {
  abort?.abort()
}
onBeforeUnmount(() => abort?.abort())
async function refreshCurrent() {
  if (!current.value) return
  const fresh = (await openingsApi.list()).find((s) => s.id === current.value!.id)
  if (fresh) replace(fresh)
}

// The end scene: converted like the frames, transparency kept.
type Layer = 'background' | 'left' | 'right'
const layerBusy = ref<Layer | null>(null)
async function pickLayer(layer: Layer, file: File) {
  if (!current.value) return
  layerBusy.value = layer
  try {
    const { blob } = await convertPicture(file, { alpha: layer !== 'background' })
    replace(await openingsApi.uploadLayer(current.value.id, layer, blob))
  } catch (err) {
    showErrors(err)
  } finally {
    layerBusy.value = null
  }
}
async function clearLayer(layer: Layer) {
  if (!current.value) return
  try {
    replace(await openingsApi.removeLayer(current.value.id, layer))
  } catch (err) {
    showErrors(err)
  }
}

async function finish() {
  if (!current.value) return
  saving.value = true
  try {
    await openingsApi.update(current.value.id, settings())
    replace(await openingsApi.finish(current.value.id))
    toast(t('openings.finished'))
  } catch (err) {
    showErrors(err)
  } finally {
    saving.value = false
  }
}

async function remove(style: ApiOpening) {
  if (!(await confirmDialog({ message: t('openings.deleteConfirm', { name: style.name }), confirmText: t('common.delete'), danger: true }))) return
  try {
    await openingsApi.remove(style.id)
    styles.value = styles.value.filter((s) => s.id !== style.id)
    toast(t('openings.deleted'), 'info')
  } catch (err) {
    showErrors(err)
  }
}
async function toggleActive(style: ApiOpening) {
  try {
    replace(await openingsApi.update(style.id, { active: !style.active }))
  } catch (err) {
    showErrors(err)
  }
}

// The preview: a sample invitation opening with this animation (its current settings), as guests see it.
const previewing = ref(false)
const previewKey = ref(0)
const previewConfig = computed(() => {
  const config = fillDefaults(null)
  if (current.value) {
    config.animation.style = 'sequence'
    config.animation.sequence = current.value.id
  }
  config.design.background = '#0c1a33'
  config.design.text_color = '#f3e6c4'
  config.content.text.en.partner1 = config.content.text.km.partner1 = 'Sokha'
  config.content.text.en.partner2 = config.content.text.km.partner2 = 'Dara'
  config.audio.music = 'none'
  config.audio.open_sound = false
  return config
})
const previewOpenings = computed(() =>
  current.value ? { [String(current.value.id)]: { ...current.value, playback: form.value.playback, fps: form.value.fps, scroll_screens: form.value.scroll_screens } } : {},
)
// Frames sent earlier (another visit) count too: the server says which are missing when finishing.
const canPreview = computed(() => !!current.value?.frames_url && !uploading.value)
</script>

<template>
  <div class="container stack">
    <div class="row">
      <h1>{{ t('openings.title') }}</h1>
      <span class="spacer" />
      <button class="btn-primary" @click="openDialog(null)"><AppIcon name="plus" />{{ t('openings.new') }}</button>
    </div>
    <p class="muted small">{{ t('openings.help') }}</p>
    <div v-if="error" class="banner banner-danger">{{ error }}</div>

    <div class="list" :aria-busy="loading && !styles.length">
      <template v-if="loading && !styles.length">
        <div v-for="i in 3" :key="i" class="card skeleton-appear"><AppSkeleton /></div>
      </template>
      <p v-else-if="!styles.length" class="muted">{{ t('openings.empty') }}</p>
      <div v-for="style in styles" :key="style.id" class="card item fade-in">
        <img v-if="firstFrame(style)" class="poster" :src="firstFrame(style)!" alt="" loading="lazy" />
        <div v-else class="poster empty"><AppIcon name="image" /></div>
        <div class="stack info">
          <div class="row wrap">
            <h2 class="name">{{ style.name }}</h2>
            <span class="badge" :class="style.status === 'ready' ? 'badge-synced' : 'badge-pending'">{{ t(`openings.status.${style.status}`) }}</span>
            <span v-if="style.status === 'ready' && !style.active" class="badge badge-neutral">{{ t('openings.notOffered') }}</span>
          </div>
          <div class="muted small">
            {{ style.playback === 'scroll' ? t('openings.playbackScroll') : t('openings.playbackAutoplay') }} ·
            {{ t('openings.frameCount', { n: style.frame_count }) }}
            <template v-if="style.in_use"> · {{ t('openings.usedBy', { n: style.in_use }) }}</template>
          </div>
          <div class="row wrap actions">
            <button class="btn-small" @click="openDialog(style)"><AppIcon name="edit" :size="14" />{{ t('common.edit') }}</button>
            <button v-if="style.status === 'ready'" class="btn-small" @click="toggleActive(style)">
              {{ style.active ? t('openings.stopOffering') : t('openings.offer') }}
            </button>
            <AppTooltip :text="style.in_use ? t('openings.inUse') : null">
              <span class="tooltip-wrap">
                <button class="btn-small btn-danger" :disabled="style.in_use > 0" @click="remove(style)"><AppIcon name="trash" :size="14" />{{ t('common.delete') }}</button>
              </span>
            </AppTooltip>
          </div>
        </div>
      </div>
    </div>

    <AppDialog :open="dialogOpen" :title="current ? current.name : t('openings.new')" size="lg" @update:open="closeDialog">
      <div class="editor">
        <div class="stack fields">
          <label>
            {{ t('openings.name') }}
            <input v-model="form.name" maxlength="80" :placeholder="t('openings.namePlaceholder')" />
            <span v-if="fieldErrors.name" class="field-error">{{ fieldErrors.name }}</span>
          </label>
          <label>{{ t('openings.playback') }} <AppSelect v-model="form.playback" :options="playbackOptions" /></label>
          <label v-if="form.playback === 'autoplay'">
            {{ t('openings.fps', { n: form.fps }) }}
            <input v-model.number="form.fps" type="range" min="12" max="60" step="1" class="slider" />
          </label>
          <label v-else>
            {{ t('openings.scrollScreens', { n: form.scroll_screens }) }}
            <input v-model.number="form.scroll_screens" type="range" min="1" max="6" step="1" class="slider" />
          </label>
          <p class="muted small">{{ form.playback === 'scroll' ? t('openings.scrollHint') : t('openings.autoplayHint') }}</p>
          <label v-if="current?.status === 'ready'" class="check"><input v-model="form.active" type="checkbox" />{{ t('openings.offered') }}</label>

          <section class="stack box">
            <h3>{{ t('openings.frames') }}</h3>
            <template v-if="current?.status === 'ready'">
              <p class="muted small">{{ t('openings.framesFixed', { n: current.frame_count }) }}</p>
            </template>
            <template v-else>
              <p class="muted small">{{ t('openings.framesHint') }}</p>
              <div class="row wrap">
                <button type="button" class="btn-small" :disabled="uploading" @click="folderInput?.click()"><AppIcon name="file" :size="14" />{{ t('openings.pickFolder') }}</button>
                <button type="button" class="btn-small" :disabled="uploading" @click="filesInput?.click()"><AppIcon name="image" :size="14" />{{ t('openings.pickFiles') }}</button>
              </div>
              <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onPick" />
              <input ref="filesInput" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden @change="onPick" />
              <p v-if="picked.length" class="small">
                {{ t('openings.picked', { n: picked.length, mb: megabytes(pickedBytes) }) }}
                <span class="muted">({{ picked[0]!.name }} … {{ picked[picked.length - 1]!.name }})</span>
              </p>
              <p v-else-if="current?.frames_url" class="muted small">{{ t('openings.pickAgain', { n: current.frame_count }) }}</p>
              <div v-if="progress" class="progress" role="progressbar" :aria-valuenow="progress.done" :aria-valuemax="progress.total">
                <span :style="{ width: `${(progress.done / progress.total) * 100}%` }" />
              </div>
              <p v-if="progress" class="muted small">{{ t('openings.progress', { done: progress.done, total: progress.total, mb: megabytes(progress.bytes) }) }}</p>
              <div class="row wrap">
                <button type="button" class="btn-primary btn-small" :disabled="!picked.length || uploading || done.size === picked.length" @click="uploadFrames">
                  {{ progress && done.size && done.size < picked.length && !uploading ? t('openings.resume') : t('openings.upload') }}
                </button>
                <button v-if="uploading" type="button" class="btn-small" @click="cancelUpload">{{ t('common.cancel') }}</button>
              </div>
            </template>
          </section>

          <section class="stack box">
            <h3>{{ t('openings.endScene') }}</h3>
            <p class="muted small">{{ current ? t('openings.endSceneHint') : t('openings.endSceneLater') }}</p>
            <template v-if="current">
              <InviteImagePicker :label="t('openings.background')" :url="current.background" :busy="layerBusy === 'background'" accept="image/png,image/jpeg,image/webp" contain @pick="pickLayer('background', $event)" @clear="clearLayer('background')" />
              <InviteImagePicker :label="t('openings.leftDecor')" :url="current.left" :busy="layerBusy === 'left'" accept="image/png,image/webp" contain @pick="pickLayer('left', $event)" @clear="clearLayer('left')" />
              <InviteImagePicker :label="t('openings.rightDecor')" :url="current.right" :busy="layerBusy === 'right'" accept="image/png,image/webp" contain @pick="pickLayer('right', $event)" @clear="clearLayer('right')" />
            </template>
          </section>

          <div class="row wrap">
            <button v-if="current" type="button" class="btn-small" :disabled="!canPreview" @click="previewing = true; previewKey++">
              <AppIcon name="eye" :size="14" />{{ t('openings.preview') }}
            </button>
            <span class="spacer" />
            <button v-if="current?.status === 'ready'" type="button" class="btn-primary" :disabled="saving" @click="saveSettings">{{ t('common.save') }}</button>
            <button v-else-if="current" type="button" class="btn-primary" :disabled="saving || !canPreview || !current.background" @click="finish">
              {{ t('openings.finish') }}
            </button>
          </div>
          <p v-if="current && current.status !== 'ready'" class="muted small">{{ t('openings.finishHint') }}</p>
        </div>
        <div v-if="previewing && current" class="preview">
          <InvitationView :key="previewKey" :config="previewConfig" :images="{}" :openings="previewOpenings" />
          <button type="button" class="btn-small replay" @click="previewKey++"><AppIcon name="replay" :size="14" />{{ t('openings.replay') }}</button>
        </div>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.list { display: grid; gap: 12px; }
.item { display: flex; gap: 16px; align-items: flex-start; }
.poster { width: 72px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 8px; flex-shrink: 0; background: var(--c-surface-2, #eee); }
.poster.empty { display: flex; align-items: center; justify-content: center; color: var(--c-muted, #888); }
.info { flex: 1; min-width: 0; gap: 6px; }
.name { margin: 0; font-size: 1.1rem; }
.wrap { flex-wrap: wrap; gap: 8px; }
.editor { display: flex; gap: 20px; align-items: flex-start; }
.fields { flex: 1; min-width: 0; }
.box { border: 1px solid var(--c-border); border-radius: 12px; padding: 12px 14px; }
.box h3 { margin: 0; font-size: 1rem; }
.progress { height: 8px; border-radius: 999px; background: var(--c-border); overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--c-primary, #7a1f2b); transition: width 0.2s ease; }
.field-error { color: var(--c-danger, #b42318); font-size: 0.85rem; }
.preview { position: sticky; top: 0; width: 280px; aspect-ratio: 9 / 16; flex-shrink: 0; border-radius: 18px; overflow: hidden; border: 6px solid #111; }
.replay { position: absolute; left: 8px; top: 12px; z-index: 10; }
.slider { padding: 0; min-height: 0; accent-color: var(--c-primary); }
@media (max-width: 760px) {
  .editor { flex-direction: column-reverse; }
  .preview { position: relative; width: min(100%, 300px); margin: 0 auto; }
}
</style>

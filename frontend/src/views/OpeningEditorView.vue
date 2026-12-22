<script setup lang="ts">
import axios from 'axios'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { openingsApi } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import type { ApiOpening } from '@/api/types'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect from '@/components/AppSelect.vue'
import AppSkeleton from '@/components/AppSkeleton.vue'
import AppTooltip from '@/components/AppTooltip.vue'
import InvitationView from '@/components/invite/InvitationView.vue'
import InviteImagePicker from '@/components/invite/InviteImagePicker.vue'
import InvitePreviewFrame from '@/components/invite/InvitePreviewFrame.vue'
import { withDefaults as fillDefaults, type PreviewDevice } from '@/invite/config'
import { MAX_LAYER_FRAMES, canExplode, explodeAnimation, frameSetToken, isAnimated } from '@/invite/animated'
import type { DecorMove } from '@/invite/config'
import { convertPicture, eachLimited, framesInOrder } from '@/invite/frames'
import { confirmDialog } from '@/utils/confirmDialog'
import { useOwnCrumb } from '@/utils/pageCrumb'
import { toast } from '@/utils/toast'

/**
 * Config → Opening animations → one animation (or a new one, openingId "new"): its settings, its frames (a
 * folder exported from a video editor, each frame converted here in the browser and uploaded a few at a time),
 * its end scene, and beside them a live preview of a sample invitation opening with it, as guests will see it.
 * Finish offers it in every event's invite designer.
 */
const props = defineProps<{ openingId: string }>()
const { t } = useI18n()
const router = useRouter()

const style = ref<ApiOpening | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const form = ref({ name: '', playback: 'scroll' as 'scroll' | 'autoplay', fps: 30, scroll_screens: 3, active: true })
const savedForm = ref('')
const fieldErrors = ref<Record<string, string>>({})
const saving = ref(false)

function take(s: ApiOpening, resetForm = false) {
  style.value = s
  if (resetForm) {
    form.value = { name: s.name, playback: s.playback, fps: s.fps, scroll_screens: s.scroll_screens, active: s.active }
    savedForm.value = JSON.stringify(form.value)
  }
}
const dirty = computed(() => !!style.value && JSON.stringify(form.value) !== savedForm.value)


function showErrors(err: unknown) {
  if (axios.isAxiosError(err) && err.response?.status === 400 && err.response.data && typeof err.response.data === 'object') {
    const data = err.response.data as Record<string, unknown>
    fieldErrors.value = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)]))
    toast(Object.values(fieldErrors.value)[0] ?? errorMessage(err), 'error')
  } else toast(errorMessage(err), 'error')
}

const playbackOptions = computed(() => [
  { value: 'scroll', label: t('openings.playbackScroll') },
  { value: 'autoplay', label: t('openings.playbackAutoplay') },
])
const settings = () => ({ name: form.value.name.trim(), playback: form.value.playback, fps: form.value.fps, scroll_screens: form.value.scroll_screens })

async function save() {
  if (!style.value) return
  saving.value = true
  fieldErrors.value = {}
  try {
    take(await openingsApi.update(style.value.id, { ...settings(), active: form.value.active }), true)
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
  if (!form.value.name.trim()) {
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
    let current = style.value
    if (!current) current = await openingsApi.create({ ...settings(), ...shape })
    else if (current.frame_count !== shape.frame_count || current.width !== shape.width || current.height !== shape.height)
      current = await openingsApi.update(current.id, { ...settings(), ...shape })
    take(current, !style.value)
    // The page's address follows (a reload comes back here, not to an empty "new").
    if (props.openingId !== String(current.id)) void router.replace({ name: 'opening', params: { openingId: current.id } })
    const id = current.id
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
    take(await openingsApi.get(id)) // its frames' address, for the preview
    replay()
    toast(t('openings.framesUploaded', { n: picked.value.length }))
  } catch (err) {
    if (signal.aborted) toast(t('openings.cancelled'), 'info')
    else showErrors(err)
  } finally {
    uploading.value = false
    abort = null
  }
}
const cancelUpload = () => abort?.abort()

// The end scene: converted like the frames, transparency kept. The overlay is drawn over the invitation, so
// it must be see-through somewhere (an opaque picture would hide the words).
type Layer = 'background' | 'left' | 'right'
const layerBusy = ref<Layer | null>(null)
// An animated picture is taken apart here into its frames, which the page plays itself (InviteDecor): its
// progress, while it is converted and sent.
const layerProgress = ref<{ done: number; total: number } | null>(null)
async function pickLayer(layer: Layer, file: File) {
  if (!style.value) return
  const id = style.value.id
  layerBusy.value = layer
  layerProgress.value = null
  try {
    let animation = null
    if (isAnimated(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()))) {
      if (!canExplode()) {
        toast(t('openings.needsChrome'), 'error')
        return
      }
      try {
        animation = await explodeAnimation(file, (done, total) => (layerProgress.value = { done, total: total * 2 }))
      } catch (err) {
        if (err instanceof Error && err.message === 'too many frames') {
          toast(t('openings.tooManyFrames', { n: MAX_LAYER_FRAMES }), 'error')
          return
        }
        if (!(err instanceof Error && err.message === 'not animated')) throw err
      }
    }
    if (animation) {
      if (layer === 'background' && !animation.transparent) {
        toast(t('openings.overlayOpaque'), 'error')
        return
      }
      const { frames, durations } = animation
      const token = frameSetToken()
      let sent = 0
      await eachLimited(frames.length, 4, async (n) => {
        await openingsApi.uploadLayerFrame(id, layer, token, n, frames[n]!)
        layerProgress.value = { done: frames.length + ++sent, total: frames.length * 2 }
      })
      take(await openingsApi.finishLayer(id, layer, token, durations, frames[0]!))
      replay()
      return
    }
    const { blob, transparent } = await convertPicture(file, { alpha: true })
    if (layer === 'background' && !transparent) {
      toast(t('openings.overlayOpaque'), 'error')
      return
    }
    take(await openingsApi.uploadLayer(id, layer, blob))
  } catch (err) {
    showErrors(err)
  } finally {
    layerBusy.value = null
    layerProgress.value = null
  }
}
// How an animated layer plays, and how a decoration comes in and goes: saved at once, then played again.
async function setLayer(layer: Layer, data: { loops?: number; smooth?: boolean; enter?: DecorMove; exit?: DecorMove }) {
  if (!style.value) return
  try {
    take(await openingsApi.setLayer(style.value.id, layer, data))
    replay()
  } catch (err) {
    showErrors(err)
  }
}
function setLoops(layer: Layer, e: Event) {
  const value = Number((e.target as HTMLInputElement).value)
  if (Number.isInteger(value) && value >= 0 && value <= 1000) void setLayer(layer, { loops: value })
}
const layerPickers = computed(() => [
  { layer: 'background' as const, label: t('openings.background') },
  { layer: 'left' as const, label: t('openings.leftDecor') },
  { layer: 'right' as const, label: t('openings.rightDecor') },
])
const motionOptions = computed(() => (['none', 'fade', 'slide'] as const).map((value) => ({ value, label: t(`openings.motion.${value}`) })))
async function clearLayer(layer: Layer) {
  if (!style.value) return
  try {
    take(await openingsApi.removeLayer(style.value.id, layer))
  } catch (err) {
    showErrors(err)
  }
}

// Frames sent earlier (another visit) count too: the server says which are missing when finishing.
const hasFrames = computed(() => !!style.value?.frames_url && !uploading.value)
async function finish() {
  if (!style.value) return
  saving.value = true
  try {
    await openingsApi.update(style.value.id, settings())
    take(await openingsApi.finish(style.value.id), true)
    toast(t('openings.finished'))
  } catch (err) {
    showErrors(err)
  } finally {
    saving.value = false
  }
}

// Leaving while frames upload, or with settings not saved, asks first.
onBeforeRouteLeave(async () => {
  if (uploading.value) {
    if (!(await confirmDialog({ message: t('openings.leaveUploading'), confirmText: t('invite.leave'), danger: true }))) return false
    abort?.abort()
    return true
  }
  return dirty.value ? await confirmDialog({ message: t('invite.leaveConfirm'), confirmText: t('invite.leave'), danger: true }) : true
})
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (uploading.value || dirty.value) e.preventDefault()
}
window.addEventListener('beforeunload', onBeforeUnload)
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  abort?.abort()
})

// The live preview: a sample invitation opening with this animation and its current settings.
const device = ref<PreviewDevice>('phone')
const devices: { value: PreviewDevice; icon: 'phone' | 'tablet' | 'monitor' }[] = [
  { value: 'phone', icon: 'phone' },
  { value: 'tablet', icon: 'tablet' },
  { value: 'desktop', icon: 'monitor' },
]
const previewKey = ref(0)
const replay = () => previewKey.value++
// A change of playback starts the preview again (it plays differently).
watch(() => [form.value.playback, form.value.scroll_screens, form.value.fps], replay)
const previewConfig = computed(() => {
  const config = fillDefaults(null)
  if (style.value) {
    // The intro, then the invitation (no cover).
    config.animation.intro = style.value.id
    config.animation.enabled = false
  }
  config.design.background = '#0c1a33'
  config.design.text_color = '#f3e6c4'
  for (const lang of ['km', 'en'] as const) {
    config.content.text[lang].partner1 = 'Sokha'
    config.content.text[lang].partner2 = 'Dara'
  }
  config.audio.music = 'none'
  config.audio.open_sound = false
  return config
})
const previewOpenings = computed(() =>
  style.value ? { [String(style.value.id)]: { ...style.value, playback: form.value.playback, fps: form.value.fps, scroll_screens: form.value.scroll_screens } } : {},
)
const sampleGuest = { en: 'Mr. Chan', km: 'លោក ចាន់' }
useOwnCrumb()
const title = computed(() => style.value?.name || form.value.name.trim() || t('openings.new'))

// Load the animation named in the address (after everything it resets is set up).
watch(
  () => props.openingId,
  async (id) => {
    // Our own move from "new" to the created animation's address keeps the page as it is.
    if (style.value && String(style.value.id) === id) return
    style.value = null
    loadError.value = null
    picked.value = []
    done.clear()
    progress.value = null
    if (id === 'new') {
      form.value = { name: '', playback: 'scroll', fps: 30, scroll_screens: 3, active: true }
      return
    }
    loading.value = true
    try {
      take(await openingsApi.get(Number(id)), true)
    } catch (err) {
      loadError.value = errorMessage(err)
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)
</script>

<template>
  <div class="container editor">
    <div v-if="loadError" class="banner banner-danger">{{ loadError }}</div>
    <div v-else-if="loading" class="card"><AppSkeleton /></div>
    <template v-else>
      <!-- The title and status take the breadcrumb's last place; the action sits at its right. -->
      <Teleport defer to="#crumb-current">
        <h1 class="title">{{ title }}</h1>
        <span v-if="style" class="badge" :class="style.status === 'ready' ? 'badge-synced' : 'badge-pending'">{{ t(`openings.status.${style.status}`) }}</span>
        <span v-if="style?.status === 'ready' && !style.active" class="badge badge-neutral">{{ t('openings.notOffered') }}</span>
      </Teleport>
      <Teleport defer to="#crumb-actions">
        <button v-if="style?.status === 'ready'" type="button" class="btn-primary action" :disabled="saving || !dirty" @click="save"><AppIcon name="check" :size="16" />{{ t('common.save') }}</button>
        <AppTooltip v-else :text="t('openings.finishHint')">
          <span class="tooltip-wrap">
            <button type="button" class="btn-primary action" :disabled="saving || !hasFrames" @click="finish">{{ t('openings.finish') }}</button>
          </span>
        </AppTooltip>
      </Teleport>

      <div class="workspace">
        <div class="stack panel">
          <details class="section card" open>
            <summary><AppIcon name="settings" :size="16" />{{ t('openings.settings') }}</summary>
            <div class="stack">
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
              <label v-if="style?.status === 'ready'" class="check"><input v-model="form.active" type="checkbox" />{{ t('openings.offered') }}</label>
              <p v-if="style && style.status !== 'ready' && dirty" class="muted small">{{ t('openings.savedOnFinish') }}</p>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="image" :size="16" />{{ t('openings.frames') }}</summary>
            <div class="stack">
              <p v-if="style?.status === 'ready'" class="muted small">{{ t('openings.framesFixed', { n: style.frame_count }) }}</p>
              <template v-else>
                <p class="muted small">{{ t('openings.framesHint') }}</p>
                <div class="row wrap">
                  <button type="button" class="btn-small" :disabled="uploading" @click="folderInput?.click()"><AppIcon name="file" :size="14" />{{ t('openings.pickFolder') }}</button>
                  <button type="button" class="btn-small" :disabled="uploading" @click="filesInput?.click()"><AppIcon name="image" :size="14" />{{ t('openings.pickFiles') }}</button>
                </div>
                <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onPick" />
                <input ref="filesInput" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden @change="onPick" />
                <p v-if="picked.length" class="small picked">
                  {{ t('openings.picked', { n: picked.length, mb: megabytes(pickedBytes) }) }}
                  <span class="muted">({{ picked[0]!.name }} … {{ picked[picked.length - 1]!.name }})</span>
                </p>
                <p v-else-if="style?.frames_url" class="muted small">{{ t('openings.pickAgain', { n: style.frame_count }) }}</p>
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
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="palette" :size="16" />{{ t('openings.endScene') }}</summary>
            <div class="stack">
              <p class="muted small">{{ style ? t('openings.endSceneHint') : t('openings.endSceneLater') }}</p>
              <template v-if="style">
                <p class="muted small">{{ t('openings.animatedHint') }}</p>
                <div v-for="{ layer, label } in layerPickers" :key="layer" class="layer">
                  <InviteImagePicker :label="label" :url="style[layer]" :busy="layerBusy === layer" accept="image/png,image/webp,image/gif" contain @pick="pickLayer(layer, $event)" @clear="clearLayer(layer)" />
                  <div v-if="layerBusy === layer && layerProgress" class="progress" role="progressbar" :aria-valuenow="layerProgress.done" :aria-valuemax="layerProgress.total">
                    <span :style="{ width: `${(100 * layerProgress.done) / layerProgress.total}%` }" />
                  </div>
                  <div v-if="style[`${layer}_frames`]" class="layer-settings">
                    <p class="muted small">{{ t('openings.decorFrames', { n: style[`${layer}_frames`]!.count }) }}</p>
                    <label>
                      {{ t('openings.loops') }}
                      <input type="number" min="0" max="1000" step="1" :value="style[`${layer}_frames`]!.loops" @change="setLoops(layer, $event)" />
                    </label>
                    <label class="check">
                      <input type="checkbox" :checked="style[`${layer}_frames`]!.smooth" @change="setLayer(layer, { smooth: ($event.target as HTMLInputElement).checked })" />
                      {{ t('openings.smoothLoop') }}
                    </label>
                  </div>
                  <div v-if="layer !== 'background' && style[layer]" class="layer-settings row wrap">
                    <label class="motion">
                      {{ t('openings.enter') }}
                      <AppSelect :model-value="style[`${layer}_motion`]?.enter ?? 'fade'" :options="motionOptions" @update:model-value="setLayer(layer, { enter: $event as DecorMove })" />
                    </label>
                    <label class="motion">
                      {{ t('openings.exit') }}
                      <AppSelect :model-value="style[`${layer}_motion`]?.exit ?? 'fade'" :options="motionOptions" @update:model-value="setLayer(layer, { exit: $event as DecorMove })" />
                    </label>
                  </div>
                </div>
              </template>
            </div>
          </details>
        </div>

        <!-- Live preview: a sample invitation opening with this animation. -->
        <div class="preview card">
          <div class="row preview-bar">
            <strong class="small">{{ t('invite.livePreview') }}</strong>
            <span class="spacer" />
            <div class="segmented" role="group" :aria-label="t('invite.device')">
              <AppTooltip v-for="d in devices" :key="d.value" :text="t(`invite.devices.${d.value}`)">
                <button type="button" class="btn-icon" :class="{ active: device === d.value }" :aria-label="t(`invite.devices.${d.value}`)" :aria-pressed="device === d.value" @click="device = d.value">
                  <AppIcon :name="d.icon" :size="16" />
                </button>
              </AppTooltip>
            </div>
            <AppTooltip :text="t('invite.replay')">
              <button type="button" class="btn-icon" :aria-label="t('invite.replay')" :disabled="!hasFrames" @click="replay"><AppIcon name="replay" :size="16" /></button>
            </AppTooltip>
          </div>
          <div class="preview-area">
            <InvitePreviewFrame v-if="hasFrames" :device="device">
              <InvitationView :key="previewKey" :config="previewConfig" :images="{}" :openings="previewOpenings" :guest-name="sampleGuest" />
            </InvitePreviewFrame>
            <p v-else class="muted empty-preview">{{ uploading ? t('openings.previewUploading') : t('openings.previewEmpty') }}</p>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; gap: 12px; }
.action { display: inline-flex; align-items: center; gap: 6px; }
/* A checkbox and its words on one line (form inputs are full-width by default). */
.check { display: flex; flex-direction: row; align-items: center; gap: 8px; font-weight: 400; }
.check input { width: auto; min-height: 0; }
.title { margin: 0; font-size: inherit; font-weight: 600; overflow-wrap: anywhere; }
.workspace { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); align-items: start; }
@media (min-width: 1000px) {
  .workspace { grid-template-columns: minmax(320px, 420px) minmax(0, 1fr); }
  .preview { position: sticky; top: calc(var(--header-height, 0px) + 12px); }
}
.panel { gap: 12px; }
.section { padding: 0; }
.section summary { display: flex; align-items: center; gap: 8px; padding: 14px 16px; cursor: pointer; font-weight: 600; list-style: none; }
.section summary::-webkit-details-marker { display: none; }
.section summary::after { content: '▾'; margin-left: auto; color: var(--c-muted); transition: transform 0.2s; }
.section:not([open]) summary::after { transform: rotate(-90deg); }
.section > .stack { padding: 0 16px 16px; }
.wrap { flex-wrap: wrap; gap: 8px; }
.picked { overflow-wrap: anywhere; }
.slider { padding: 0; min-height: 0; accent-color: var(--c-primary); }
.progress { height: 8px; border-radius: 999px; background: var(--c-border); overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--c-primary); transition: width 0.2s ease; }
.layer { display: flex; flex-direction: column; gap: 8px; }
.layer-settings { display: flex; flex-direction: column; gap: 8px; padding-left: 12px; border-left: 2px solid var(--c-border); }
.layer-settings.row { flex-direction: row; }
.motion { flex: 1; min-width: 140px; }
.field-error { color: var(--c-danger); font-size: 0.85rem; }
.preview { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.preview-bar { gap: 6px; flex-wrap: wrap; }
.preview-area { height: min(78vh, 760px); min-height: 460px; border-radius: 10px; background: var(--c-bg); display: flex; }
.preview-area > :first-child { flex: 1; }
.empty-preview { margin: auto; padding: 24px; text-align: center; max-width: 36ch; }
.segmented { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--c-border); border-radius: 10px; }
.segmented button { border: 0; background: none; display: inline-flex; align-items: center; gap: 4px; }
.segmented button.active { background: var(--c-primary); color: #fff; }
</style>

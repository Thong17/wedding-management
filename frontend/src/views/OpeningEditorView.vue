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
import InvitePreviewFrame from '@/components/invite/InvitePreviewFrame.vue'
import OpeningLayerField from '@/components/invite/OpeningLayerField.vue'
import { withDefaults as fillDefaults, type PreviewDevice } from '@/invite/config'
import { MAX_LAYER_FRAMES, canExplode, explodeAnimation, frameSetToken, isAnimated } from '@/invite/animated'
import type { DecorMove } from '@/invite/config'
import { convertPicture, eachLimited, framesInOrder } from '@/invite/frames'
import { MAX_OPENING_FRAMES, TooManyVideoFrames, UnreadableVideo, isVideo, videoFrames } from '@/invite/videoFrames'
import { SCREEN_SHAPES, forScreen, type OpeningScreen } from '@/invite/openingScreen'
import type { OpeningScreenKey } from '@/invite/config'
import { confirmDialog } from '@/utils/confirmDialog'
import { useOwnCrumb } from '@/utils/pageCrumb'
import { toast } from '@/utils/toast'

/**
 * Config → Opening animations → one animation (or a new one, openingId "new"): its settings, its frames (a
 * folder exported from a video editor, each frame converted here in the browser and uploaded a few at a time),
 * its end scene (each also for tablets and laptops, optional: a screen plays the version nearest its shape), and
 * beside them a live preview of a sample invitation opening with it, as guests will see it.
 * Finish offers it in every event's invite designer.
 */
const props = defineProps<{ openingId: string }>()
const { t } = useI18n()
const router = useRouter()

const style = ref<ApiOpening | null>(null)
const loading = ref(false)
const loadError = ref<string | null>(null)
const form = ref({ name: '', playback: 'scroll' as 'scroll' | 'autoplay', fit: 'cover' as 'cover' | 'stretch', fps: 30, scroll_screens: 3, active: true })
const savedForm = ref('')
const fieldErrors = ref<Record<string, string>>({})
const saving = ref(false)

function take(s: ApiOpening, resetForm = false) {
  style.value = s
  if (resetForm) {
    form.value = { name: s.name, playback: s.playback, fit: s.fit ?? 'cover', fps: s.fps, scroll_screens: s.scroll_screens, active: s.active }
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
const fitOptions = computed(() => [
  { value: 'cover', label: t('openings.fitCover') },
  { value: 'stretch', label: t('openings.fitStretch') },
])
const settings = () => ({ name: form.value.name.trim(), playback: form.value.playback, fit: form.value.fit, fps: form.value.fps, scroll_screens: form.value.scroll_screens })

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

// Frames: a folder (or a selection) of pictures, in name order; or, with no pictures in it, a video (an MP4), its
// frames taken here at the animation's frames per second (videoFrames), already converted.
const picked = ref<File[]>([])
const folderInput = ref<HTMLInputElement | null>(null)
const filesInput = ref<HTMLInputElement | null>(null)
const pickedVideo = ref<File | null>(null)
// The frames taken from it: their size, and the frames per second they were taken at (taken again at upload if
// that has changed since).
let videoShape: { width: number; height: number; fps: number } | null = null
const reading = ref<{ done: number; total: number } | null>(null)
let readAbort: AbortController | null = null
async function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  done.clear()
  progress.value = null
  versionToken = ''
  picked.value = framesInOrder(files)
  pickedVideo.value = null
  videoShape = null
  const video = picked.value.length ? undefined : files.filter(isVideo).sort((a, b) => a.name.localeCompare(b.name))[0]
  if (video) {
    pickedVideo.value = video
    await readVideo()
  } else if (!picked.value.length) toast(t('openings.noFrames'), 'error')
}
/** Takes the picked video's frames at the current frames per second; false if it couldn't. */
async function readVideo(): Promise<boolean> {
  const video = pickedVideo.value
  if (!video) return false
  readAbort?.abort()
  const aborter = (readAbort = new AbortController())
  const fps = form.value.fps
  picked.value = []
  reading.value = { done: 0, total: 0 }
  try {
    const taken = await videoFrames(video, fps, { max: MAX_OPENING_FRAMES, signal: aborter.signal, onFrame: (done, total) => (reading.value = { done, total }) })
    picked.value = taken.files
    videoShape = { width: taken.width, height: taken.height, fps }
    return true
  } catch (err) {
    if (aborter.signal.aborted) return false
    pickedVideo.value = null
    if (err instanceof TooManyVideoFrames) toast(t('openings.videoTooLong', { n: err.frames, fps, max: MAX_OPENING_FRAMES }), 'error')
    else if (err instanceof UnreadableVideo) toast(t('openings.videoUnreadable'), 'error')
    else showErrors(err)
    return false
  } finally {
    if (readAbort === aborter) {
      readAbort = null
      reading.value = null
    }
  }
}
/** Frame `n` ready to upload: as taken from the video, or a picked picture converted (as the first, `as`). */
async function frameReady(n: number, as?: string): Promise<{ blob: Blob; width: number; height: number }> {
  const file = picked.value[n]!
  if (videoShape) return { blob: file, width: videoShape.width, height: videoShape.height }
  return convertPicture(file, { as })
}
/** Before an upload: a video's frames taken again if the frames per second changed since (nothing sent yet). */
async function videoUpToDate(): Promise<boolean> {
  if (!pickedVideo.value || !videoShape || videoShape.fps === form.value.fps || done.size) return true
  return readVideo()
}
const pickedBytes = computed(() => picked.value.reduce((sum, f) => sum + f.size, 0))
const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)

// Converting and uploading, 4 at a time. Frames already sent are skipped when resumed after a failure.
const done = reactive(new Set<number>())
const progress = ref<{ done: number; total: number; bytes: number } | null>(null)
const uploading = ref(false)
let abort: AbortController | null = null
async function uploadFrames() {
  if (device.value !== 'phone') return uploadVersion(device.value)
  if (!picked.value.length || uploading.value) return
  if (!form.value.name.trim()) {
    fieldErrors.value = { name: t('openings.nameNeeded') }
    return
  }
  if (!(await videoUpToDate()) || !picked.value.length) return
  uploading.value = true
  abort = new AbortController()
  const signal = abort.signal
  try {
    // The first frame gives the size (and, through the browser, the format every frame then uses).
    const first = await frameReady(0)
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
      const { blob } = n === 0 ? first : await frameReady(n, type)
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

// A tablet or laptop version's frames: sent as a new set (resumed with the same one after a failure), then
// finished, which swaps them in (also on a finished animation in use: its old frames go once the new are there).
let versionToken = ''
async function uploadVersion(screen: OpeningScreenKey) {
  if (!style.value || !picked.value.length || uploading.value) return
  if (!(await videoUpToDate()) || !picked.value.length) return
  uploading.value = true
  abort = new AbortController()
  const signal = abort.signal
  const id = style.value.id
  try {
    const first = await frameReady(0)
    // Another shape than the screen's still goes up (the page crops it to fill the screen).
    if (Math.abs(Math.log(first.width / first.height / SCREEN_SHAPES[screen])) > 0.2)
      toast(t('openings.screenShape', { w: first.width, h: first.height, screen: screenName(screen).toLowerCase() }), 'info')
    versionToken ||= frameSetToken()
    const token = versionToken
    const type = first.blob.type
    progress.value = { done: done.size, total: picked.value.length, bytes: progress.value?.bytes ?? 0 }
    await eachLimited(picked.value.length, 4, async (n) => {
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
      if (done.has(n)) return
      const { blob } = n === 0 ? first : await frameReady(n, type)
      await openingsApi.uploadScreenFrame(id, screen, token, n, blob, signal)
      done.add(n)
      progress.value = { done: done.size, total: picked.value.length, bytes: progress.value!.bytes + blob.size }
    })
    take(await openingsApi.finishScreen(id, screen, { token, frame_count: picked.value.length, width: first.width, height: first.height }))
    versionToken = ''
    replay()
    toast(t('openings.screenUploaded', { screen: screenName(screen), n: picked.value.length }))
    // Done: the version's frames now show as uploaded (to replace them, others are picked).
    picked.value = []
    pickedVideo.value = null
    videoShape = null
    done.clear()
    progress.value = null
  } catch (err) {
    if (signal.aborted) toast(t('openings.cancelled'), 'info')
    else showErrors(err)
  } finally {
    uploading.value = false
    abort = null
  }
}
async function removeVersion(screen: OpeningScreenKey) {
  if (!style.value) return
  const name = screenName(screen).toLowerCase()
  if (!(await confirmDialog({ message: t('openings.removeScreenAsk', { screen: name }), confirmText: t('invite.replies.remove'), danger: true }))) return
  try {
    take(await openingsApi.removeScreen(style.value.id, screen))
    replay()
    toast(t('openings.screenRemoved', { screen: screenName(screen) }))
  } catch (err) {
    showErrors(err)
  }
}

// The end scene: converted like the frames, transparency kept. The overlay is drawn over the invitation, so
// it must be see-through somewhere (an opaque picture would hide the words), unless it is set to go behind
// the words (background_front: false), where any picture will do.
// The idle loop (on the intro's first screen) is uploaded the same way, as an animation only.
type Layer = 'background' | 'left' | 'right' | 'idle'
const layerBusy = ref<Layer | null>(null)
// An animated picture is taken apart here into its frames, which the page plays itself (InviteDecor): its
// progress, while it is converted and sent.
const layerProgress = ref<{ done: number; total: number } | null>(null)
async function pickLayer(layer: Layer, file: File) {
  if (!style.value) return
  const id = style.value.id
  const screen = device.value
  // Only an overlay in front of the words must be see-through (each screen's version has its own setting).
  const mustSeeThrough = layer === 'background' && shownStyle.value?.background_front !== false
  layerBusy.value = layer
  layerProgress.value = null
  try {
    let animation = null
    const animated = isAnimated(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()))
    if (layer === 'idle' && !animated) {
      toast(t('openings.idleNeedsAnimation'), 'error')
      return
    }
    if (animated) {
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
        if (layer === 'idle') {
          toast(t('openings.idleNeedsAnimation'), 'error')
          return
        }
      }
    }
    if (animation) {
      if (mustSeeThrough && !animation.transparent) {
        toast(t('openings.overlayOpaque'), 'error')
        return
      }
      const { frames, durations } = animation
      const token = frameSetToken()
      let sent = 0
      await eachLimited(frames.length, 4, async (n) => {
        if (left) return // left the page: not sent (the frames sent are dropped at the layer's next upload)
        await openingsApi.uploadLayerFrame(id, layer, token, n, frames[n]!, undefined, screen)
        layerProgress.value = { done: frames.length + ++sent, total: frames.length * 2 }
      })
      if (left) return
      take(await openingsApi.finishLayer(id, layer, token, durations, frames[0]!, screen))
      replay()
      return
    }
    const { blob, transparent } = await convertPicture(file, { alpha: true })
    if (mustSeeThrough && !transparent) {
      toast(t('openings.overlayOpaque'), 'error')
      return
    }
    take(await openingsApi.uploadLayer(id, layer, blob, screen))
  } catch (err) {
    showErrors(err)
  } finally {
    layerBusy.value = null
    layerProgress.value = null
  }
}
// How an animated layer plays, and how a decoration comes in and goes: saved at once, then played again.
async function setLayer(layer: Layer, data: { loops?: number; smooth?: boolean; enter?: DecorMove; exit?: DecorMove; front?: boolean }) {
  if (!style.value) return
  try {
    // Back in front of the words: the picture already there must be see-through, as on upload.
    if (data.front && shownStyle.value?.background && !(await seeThrough(shownStyle.value.background))) {
      toast(t('openings.overlayOpaque'), 'error')
      return
    }
    take(await openingsApi.setLayer(style.value.id, layer, data, device.value))
    replay()
  } catch (err) {
    showErrors(err)
  }
}
// Whether a stored picture has a see-through part (a small copy is enough). One that can't be read is taken
// as it is: it was accepted before.
async function seeThrough(url: string): Promise<boolean> {
  try {
    const response = await fetch(url)
    if (!response.ok) return true
    return (await convertPicture(await response.blob(), { alpha: true, maxSide: 256 })).transparent
  } catch {
    return true
  }
}
const layerPickers = computed(() => [
  { layer: 'background' as const, label: t('openings.background') },
  { layer: 'left' as const, label: t('openings.leftDecor') },
  { layer: 'right' as const, label: t('openings.rightDecor') },
])
async function clearLayer(layer: Layer) {
  if (!style.value) return
  try {
    take(await openingsApi.removeLayer(style.value.id, layer, device.value))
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
let left = false
onBeforeRouteLeave(async () => {
  if (layerBusy.value && layerProgress.value) {
    if (!(await confirmDialog({ message: t('openings.leaveUploading'), confirmText: t('invite.leave'), danger: true }))) return false
    left = true
    return true
  }
  if (uploading.value) {
    if (!(await confirmDialog({ message: t('openings.leaveUploading'), confirmText: t('invite.leave'), danger: true }))) return false
    abort?.abort()
    return true
  }
  return dirty.value ? await confirmDialog({ message: t('invite.leaveConfirm'), confirmText: t('invite.leave'), danger: true }) : true
})
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (uploading.value || layerBusy.value || dirty.value) e.preventDefault()
}
window.addEventListener('beforeunload', onBeforeUnload)
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  abort?.abort()
  readAbort?.abort()
})

// The live preview: a sample invitation opening with this animation and its current settings.
const device = ref<PreviewDevice>('phone')
const devices: { value: PreviewDevice; icon: 'phone' | 'tablet' | 'monitor' }[] = [
  { value: 'phone', icon: 'phone' },
  { value: 'tablet', icon: 'tablet' },
  { value: 'desktop', icon: 'monitor' },
]
const screenName = (screen: OpeningScreen) => t(`openings.screens.${screen}`)
// The version shown in the Frames and End scene sections (and on the preview): the phone's, or a tablet's or
// laptop's. Switching drops frames picked for another screen (not while they upload).
const version = computed(() => (device.value === 'phone' ? null : (style.value?.screens?.[device.value] ?? null)))
const shownStyle = computed(() => (style.value ? forScreen(style.value, device.value) : null))
const layersReady = computed(() => device.value === 'phone' || !!version.value)
function chooseScreen(screen: OpeningScreen) {
  if (uploading.value || screen === device.value) return
  device.value = screen
  // What was picked was for the other screen: a video still being taken apart stops too.
  readAbort?.abort()
  picked.value = []
  pickedVideo.value = null
  videoShape = null
  done.clear()
  progress.value = null
  versionToken = ''
}
const previewKey = ref(0)
const replay = () => previewKey.value++
// A change of playback starts the preview again (it plays differently).
watch(() => [form.value.playback, form.value.fit, form.value.scroll_screens, form.value.fps], replay)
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
  style.value ? { [String(style.value.id)]: { ...style.value, playback: form.value.playback, fit: form.value.fit, fps: form.value.fps, scroll_screens: form.value.scroll_screens } } : {},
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
      form.value = { name: '', playback: 'scroll', fit: 'cover', fps: 30, scroll_screens: 3, active: true }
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
              <label>{{ t('openings.fit') }} <AppSelect v-model="form.fit" :options="fitOptions" /></label>
              <p class="muted small">{{ t('openings.fitHint') }}</p>
              <label v-if="style?.status === 'ready'" class="check"><input v-model="form.active" type="checkbox" />{{ t('openings.offered') }}</label>
              <p v-if="style && style.status !== 'ready' && dirty" class="muted small">{{ t('openings.savedOnFinish') }}</p>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="image" :size="16" />{{ t('openings.frames') }}</summary>
            <div class="stack">
              <div class="row screen-bar">
                <span class="small muted">{{ t('openings.screen') }}</span>
                <div class="segmented" role="group" :aria-label="t('openings.screen')">
                  <button v-for="d in devices" :key="d.value" type="button" class="btn-small" :class="{ active: device === d.value }" :aria-pressed="device === d.value" :disabled="uploading && device !== d.value" @click="chooseScreen(d.value)">
                    <AppIcon :name="d.icon" :size="14" />{{ screenName(d.value) }}
                  </button>
                </div>
              </div>
              <!-- A tablet or laptop version: optional, changed at any time. -->
              <template v-if="device !== 'phone'">
                <p class="muted small">{{ t(`openings.screenHint.${device}`) }} {{ t('openings.screenOptional') }}</p>
                <p v-if="!style?.frames_url" class="muted small">{{ t('openings.screenNeedsPhone') }}</p>
                <template v-else>
                  <p v-if="version && !picked.length" class="small">{{ t('openings.screenHas', { n: version.frame_count, w: version.width, h: version.height }) }}</p>
                  <div class="row wrap">
                    <button type="button" class="btn-small" :disabled="uploading || !!reading" @click="folderInput?.click()"><AppIcon name="file" :size="14" />{{ t('openings.pickFolder') }}</button>
                    <button type="button" class="btn-small" :disabled="uploading || !!reading" @click="filesInput?.click()"><AppIcon name="image" :size="14" />{{ t('openings.pickFiles') }}</button>
                  </div>
                </template>
              </template>
              <p v-else-if="style?.status === 'ready'" class="muted small">{{ t('openings.framesFixed', { n: style.frame_count }) }}</p>
              <template v-if="device === 'phone' ? style?.status !== 'ready' : !!style?.frames_url">
                <template v-if="device === 'phone'">
                  <p class="muted small">{{ t('openings.framesHint', { fps: form.fps }) }}</p>
                  <div class="row wrap">
                    <button type="button" class="btn-small" :disabled="uploading || !!reading" @click="folderInput?.click()"><AppIcon name="file" :size="14" />{{ t('openings.pickFolder') }}</button>
                    <button type="button" class="btn-small" :disabled="uploading || !!reading" @click="filesInput?.click()"><AppIcon name="image" :size="14" />{{ t('openings.pickFiles') }}</button>
                  </div>
                </template>
                <input ref="folderInput" type="file" webkitdirectory multiple hidden @change="onPick" />
                <input ref="filesInput" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,.mp4,.m4v,.mov,.webm" multiple hidden @change="onPick" />
                <!-- A video: its frames being taken, then how many, at what speed. -->
                <template v-if="reading">
                  <div class="progress" role="progressbar" :aria-valuenow="reading.done" :aria-valuemax="reading.total || undefined">
                    <span :style="{ width: `${reading.total ? (reading.done / reading.total) * 100 : 0}%` }" />
                  </div>
                  <p class="muted small">{{ t('openings.videoReading', { done: reading.done, total: reading.total || '…' }) }}</p>
                </template>
                <p v-else-if="picked.length && pickedVideo" class="small picked">
                  {{ t('openings.pickedVideo', { n: picked.length, name: pickedVideo.name, fps: form.fps, mb: megabytes(pickedBytes) }) }}
                </p>
                <p v-else-if="picked.length" class="small picked">
                  {{ t('openings.picked', { n: picked.length, mb: megabytes(pickedBytes) }) }}
                  <span class="muted">({{ picked[0]!.name }} … {{ picked[picked.length - 1]!.name }})</span>
                </p>
                <p v-else-if="device === 'phone' && style?.frames_url" class="muted small">{{ t('openings.pickAgain', { n: style.frame_count }) }}</p>
                <div v-if="progress" class="progress" role="progressbar" :aria-valuenow="progress.done" :aria-valuemax="progress.total">
                  <span :style="{ width: `${(progress.done / progress.total) * 100}%` }" />
                </div>
                <p v-if="progress" class="muted small">{{ t('openings.progress', { done: progress.done, total: progress.total, mb: megabytes(progress.bytes) }) }}</p>
                <div class="row wrap">
                  <button type="button" class="btn-primary btn-small" :disabled="!picked.length || uploading || !!reading || done.size === picked.length" @click="uploadFrames">
                    {{ progress && done.size && done.size < picked.length && !uploading ? t('openings.resume') : t('openings.upload') }}
                  </button>
                  <button v-if="uploading" type="button" class="btn-small" @click="cancelUpload">{{ t('common.cancel') }}</button>
                </div>
              </template>
              <button v-if="device !== 'phone' && version && !uploading" type="button" class="btn-small btn-danger remove-version" @click="removeVersion(device)">
                <AppIcon name="trash" :size="14" />{{ t('openings.removeScreen', { screen: screenName(device).toLowerCase() }) }}
              </button>
              <template v-if="shownStyle && layersReady">
                <p class="muted small">{{ t('openings.idleHint') }}</p>
                <OpeningLayerField
                  :style="shownStyle"
                  layer="idle"
                  :label="t('openings.idleLoop')"
                  :busy="layerBusy === 'idle'"
                  :progress="layerProgress"
                  @pick="pickLayer('idle', $event)"
                  @clear="clearLayer('idle')"
                  @set="setLayer('idle', $event)"
                />
              </template>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="palette" :size="16" />{{ t('openings.endScene') }}</summary>
            <div class="stack">
              <div class="row screen-bar">
                <span class="small muted">{{ t('openings.screen') }}</span>
                <div class="segmented" role="group" :aria-label="t('openings.screen')">
                  <button v-for="d in devices" :key="d.value" type="button" class="btn-small" :class="{ active: device === d.value }" :aria-pressed="device === d.value" :disabled="uploading && device !== d.value" @click="chooseScreen(d.value)">
                    <AppIcon :name="d.icon" :size="14" />{{ screenName(d.value) }}
                  </button>
                </div>
              </div>
              <p class="muted small">{{ style ? t('openings.endSceneHint') : t('openings.endSceneLater') }}</p>
              <p v-if="style && !layersReady" class="muted small">{{ style.frames_url ? t('openings.screenFramesFirst') : t('openings.screenNeedsPhone') }}</p>
              <template v-if="shownStyle && layersReady">
                <p class="muted small">{{ t('openings.animatedHint') }}</p>
                <p v-if="device !== 'phone'" class="muted small">{{ t('openings.motionShared') }}</p>
                <OpeningLayerField
                  v-for="{ layer, label } in layerPickers"
                  :key="`${device}-${layer}`"
                  :style="shownStyle"
                  :layer="layer"
                  :label="label"
                  :busy="layerBusy === layer"
                  :progress="layerProgress"
                  @pick="pickLayer(layer, $event)"
                  @clear="clearLayer(layer)"
                  @set="setLayer(layer, $event)"
                />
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
                <button type="button" class="btn-icon" :class="{ active: device === d.value }" :aria-label="t(`invite.devices.${d.value}`)" :aria-pressed="device === d.value" :disabled="uploading && device !== d.value" @click="chooseScreen(d.value)">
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
.field-error { color: var(--c-danger); font-size: 0.85rem; }
.preview { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.preview-bar { gap: 6px; flex-wrap: wrap; }
.preview-area { height: min(78vh, 760px); min-height: 460px; border-radius: 10px; background: var(--c-bg); display: flex; }
.preview-area > :first-child { flex: 1; }
.empty-preview { margin: auto; padding: 24px; text-align: center; max-width: 36ch; }
.segmented { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--c-border); border-radius: 10px; }
.segmented button { border: 0; background: none; display: inline-flex; align-items: center; gap: 4px; }
.segmented button.active { background: var(--c-primary); color: #fff; }
.screen-bar { gap: 8px; flex-wrap: wrap; align-items: center; }
.screen-bar .segmented button { min-height: 0; padding: 4px 10px; gap: 6px; }
.remove-version { align-self: flex-start; }
</style>

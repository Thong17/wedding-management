<script setup lang="ts">
import axios from 'axios'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { openingsApi } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import type { ApiOpening } from '@/api/types'
import AppIcon from '@/components/AppIcon.vue'
import AppSkeleton from '@/components/AppSkeleton.vue'
import AppTooltip from '@/components/AppTooltip.vue'
import { frameUrl } from '@/invite/frames'
import { screensOf } from '@/invite/openingScreen'
import { confirmDialog } from '@/utils/confirmDialog'
import { toast } from '@/utils/toast'

/**
 * Config → Opening animations: the library of image-sequence openings every event's invite designer can choose.
 * Each opens on its own page (OpeningEditorView) to make or change it.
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

function failed(err: unknown) {
  const data = axios.isAxiosError(err) && err.response?.status === 400 ? (err.response.data as Record<string, unknown>) : null
  const first = data && Object.values(data)[0]
  toast(first ? String(Array.isArray(first) ? first[0] : first) : errorMessage(err), 'error')
}

async function remove(style: ApiOpening) {
  if (!(await confirmDialog({ message: t('openings.deleteConfirm', { name: style.name }), confirmText: t('common.delete'), danger: true }))) return
  try {
    await openingsApi.remove(style.id)
    styles.value = styles.value.filter((s) => s.id !== style.id)
    toast(t('openings.deleted'), 'info')
  } catch (err) {
    failed(err)
  }
}
async function toggleActive(style: ApiOpening) {
  try {
    const updated = await openingsApi.update(style.id, { active: !style.active })
    styles.value = styles.value.map((s) => (s.id === updated.id ? updated : s))
  } catch (err) {
    failed(err)
  }
}
// Which screens it has a version for (the phone's always, once it has frames).
const versionsOf = (style: ApiOpening) =>
  screensOf(style)
    .map(({ screen }) => t(`openings.screens.${screen}`))
    .join(' · ')
</script>

<template>
  <div class="stack">
    <div class="row">
      <p class="muted small help">{{ t('openings.help') }}</p>
      <span class="spacer" />
      <RouterLink class="btn btn-primary" :to="{ name: 'opening', params: { openingId: 'new' } }"><AppIcon name="plus" />{{ t('openings.new') }}</RouterLink>
    </div>
    <div v-if="error" class="banner banner-danger">{{ error }}</div>

    <div class="grid" :aria-busy="loading && !styles.length">
      <template v-if="loading && !styles.length">
        <div v-for="i in 3" :key="i" class="card skeleton-appear"><AppSkeleton /></div>
      </template>
      <p v-else-if="!styles.length" class="muted">{{ t('openings.empty') }}</p>
      <div v-for="style in styles" :key="style.id" class="card item fade-in">
        <RouterLink class="poster-link" :to="{ name: 'opening', params: { openingId: style.id } }" :aria-label="style.name">
          <img v-if="firstFrame(style)" class="poster" :src="firstFrame(style)!" alt="" loading="lazy" />
          <span v-else class="poster empty"><AppIcon name="image" /></span>
        </RouterLink>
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
          <div v-if="style.frames_url" class="muted small">{{ t('openings.versions', { list: versionsOf(style) }) }}</div>
          <div class="row wrap">
            <RouterLink class="btn btn-small" :to="{ name: 'opening', params: { openingId: style.id } }"><AppIcon name="edit" :size="14" />{{ t('common.edit') }}</RouterLink>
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
  </div>
</template>

<style scoped>
.help { margin: 0; max-width: 70ch; }
.grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); }
.item { display: flex; gap: 16px; align-items: flex-start; }
.poster-link { flex-shrink: 0; }
.poster { display: block; width: 84px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 8px; background: var(--c-bg); }
.poster.empty { display: flex; align-items: center; justify-content: center; color: var(--c-muted); border: 1px dashed var(--c-border); }
.info { flex: 1; min-width: 0; gap: 6px; }
.name { margin: 0; font-size: 1.1rem; }
.wrap { flex-wrap: wrap; gap: 8px; }
.btn { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
</style>

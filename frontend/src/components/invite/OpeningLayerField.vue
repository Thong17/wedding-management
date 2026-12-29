<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ApiOpening } from '@/api/types'
import AppSelect from '@/components/AppSelect.vue'
import InviteImagePicker from '@/components/invite/InviteImagePicker.vue'
import type { DecorMove } from '@/invite/config'

/**
 * One picture layer of a library intro animation, in its editor: the picture (still or animated), the upload's
 * progress, and its settings: how an animation plays (Loop, Smooth loop), for the overlay whether it is
 * see-through in front of the words or behind them, and for the left and right decorations, how they come in
 * and go.
 */
type Layer = 'background' | 'left' | 'right' | 'idle'
type Settings = { loops?: number; smooth?: boolean; enter?: DecorMove; exit?: DecorMove; front?: boolean }
const props = defineProps<{
  style: ApiOpening
  layer: Layer
  label: string
  busy: boolean
  progress: { done: number; total: number } | null
}>()
const emit = defineEmits<{ pick: [file: File]; clear: []; set: [settings: Settings] }>()
const { t } = useI18n()

const frames = computed(() => props.style[`${props.layer}_frames`] ?? null)
const decor = computed(() => (props.layer === 'left' || props.layer === 'right' ? props.layer : null))
const motion = computed(() => (decor.value ? props.style[`${decor.value}_motion`] : undefined))
const motionOptions = computed(() => (['none', 'fade', 'slide'] as const).map((value) => ({ value, label: t(`openings.motion.${value}`) })))

// Ticked back on, the editor checks the picture is see-through first; until it says so, the box shows the
// setting as saved.
function setFront(e: Event) {
  const input = e.target as HTMLInputElement
  const front = input.checked
  input.checked = props.style.background_front !== false
  emit('set', { front })
}

// A whole number 0–1000; anything else is put back as it was.
function setLoops(e: Event) {
  const input = e.target as HTMLInputElement
  const value = Number(input.value)
  if (input.value !== '' && Number.isInteger(value) && value >= 0 && value <= 1000) emit('set', { loops: value })
  else input.value = String(frames.value?.loops ?? 0)
}
</script>

<template>
  <div class="layer">
    <InviteImagePicker :label="label" :url="style[layer] ?? null" :busy="busy" accept="image/png,image/webp,image/gif" contain @pick="emit('pick', $event)" @clear="emit('clear')" />
    <!-- The overlay: see-through, in front of the words (as before), or behind them, where it may be opaque.
         Shown before a picture is chosen too: untick it first to upload an opaque one. -->
    <label v-if="layer === 'background'" class="check">
      <input type="checkbox" :checked="style.background_front !== false" :disabled="busy" @change="setFront" />
      {{ t('openings.overlayFront') }}
    </label>
    <p v-if="layer === 'background'" class="muted small">{{ style.background_front === false ? t('openings.overlayBehindHint') : t('openings.overlayFrontHint') }}</p>
    <div v-if="busy && progress" class="progress" role="progressbar" :aria-valuenow="progress.done" :aria-valuemax="progress.total">
      <span :style="{ width: `${(100 * progress.done) / progress.total}%` }" />
    </div>
    <div v-if="frames" class="layer-settings">
      <p class="muted small">{{ t('openings.decorFrames', { n: frames.count }) }}</p>
      <label>
        {{ t('openings.loops') }}
        <input type="number" min="0" max="1000" step="1" :value="frames.loops" @change="setLoops" />
      </label>
      <label class="check">
        <input type="checkbox" :checked="frames.smooth" @change="emit('set', { smooth: ($event.target as HTMLInputElement).checked })" />
        {{ t('openings.smoothLoop') }}
      </label>
    </div>
    <div v-if="decor && style[layer]" class="layer-settings row wrap">
      <label class="motion">
        {{ t('openings.enter') }}
        <AppSelect :model-value="motion?.enter ?? 'fade'" :options="motionOptions" @update:model-value="emit('set', { enter: $event as DecorMove })" />
      </label>
      <label class="motion">
        {{ t('openings.exit') }}
        <AppSelect :model-value="motion?.exit ?? 'fade'" :options="motionOptions" @update:model-value="emit('set', { exit: $event as DecorMove })" />
      </label>
    </div>
  </div>
</template>

<style scoped>
.layer { display: flex; flex-direction: column; gap: 8px; }
.layer-settings { display: flex; flex-direction: column; gap: 8px; padding-left: 12px; border-left: 2px solid var(--c-border); }
.layer-settings.row { flex-direction: row; }
.motion { flex: 1; min-width: 140px; }
.check { display: flex; flex-direction: row; align-items: center; gap: 8px; font-weight: 400; }
.check input { width: auto; min-height: 0; }
.progress { height: 8px; border-radius: 999px; background: var(--c-border); overflow: hidden; }
.progress span { display: block; height: 100%; background: var(--c-primary); transition: width 0.2s ease; }
</style>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { OwnPhoto } from '@/api/endpoints'
import { useGuestPhotos } from '@/invite/guestPhotos'
import type { InviteLabels } from '@/invite/labels'
import InvitePhotoDelete from './InvitePhotoDelete.vue'

/**
 * The photo hunter's approved photos, at the very bottom of the invitation: a masonry of the grid's copies,
 * newest first (each photo goes into the shortest column, so those that come later only add at the bottom).
 * Each one shows its tiny copy blurred until its own loads (lazily, as it nears the screen), then fades in.
 * Near the end, the next page comes. Tapping one opens it full size; the guest's own have a delete button.
 * InviteCard shows it once there is an approved photo.
 */
const props = defineProps<{ slug: string; labels: InviteLabels }>()
const emit = defineEmits<{ openPhoto: [photos: string[], index: number] }>()

const store = useGuestPhotos(props.slug)
store.start()
const { approved, ownIds } = store

// Two columns on a phone, three where there is room.
const root = ref<HTMLElement | null>(null)
const columnCount = ref(2)
const columns = computed(() => {
  const list: { photo: OwnPhoto; index: number }[][] = Array.from({ length: columnCount.value }, () => [])
  const heights = list.map(() => 0)
  approved.value.forEach((photo, index) => {
    const shortest = heights.indexOf(Math.min(...heights))
    list[shortest].push({ photo, index })
    heights[shortest] += photo.width && photo.height ? photo.height / photo.width : 1
  })
  return list
})
const shape = (photo: OwnPhoto) => (photo.width && photo.height ? `${photo.width} / ${photo.height}` : '1')

// Loaded (its own copy, no longer the blurred one).
const loaded = reactive(new Set<number>())

const end = ref<HTMLElement | null>(null)
let resize: ResizeObserver | null = null
let near: IntersectionObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') return // (tests)
  resize = new ResizeObserver(([entry]) => (columnCount.value = entry.contentRect.width >= 560 ? 3 : 2))
  if (root.value) resize.observe(root.value)
  near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void store.load(true), { rootMargin: '600px 0px' })
  if (end.value) near.observe(end.value)
})
onBeforeUnmount(() => {
  resize?.disconnect()
  near?.disconnect()
})

const open = (index: number) => emit('openPhoto', approved.value.map((p) => p.url), index)
</script>

<template>
  <div ref="root" class="wall">
    <div class="columns" :style="{ '--columns': columnCount }">
      <div v-for="(column, c) in columns" :key="c" class="column">
        <div v-for="{ photo, index } in column" :key="photo.id" class="tile" :style="{ aspectRatio: shape(photo) }">
          <button type="button" class="thumb" @click="open(index)">
            <span v-if="photo.blur && !loaded.has(photo.id)" class="blur" :style="{ backgroundImage: `url(${photo.blur})` }" />
            <img :src="photo.thumb" alt="" loading="lazy" decoding="async" :class="{ shown: loaded.has(photo.id) }" @load="loaded.add(photo.id)" />
            <span v-if="photo.name" class="by">{{ photo.name }}</span>
          </button>
          <InvitePhotoDelete v-if="ownIds.has(photo.id)" :labels="labels" @remove="store.remove(photo.id)" />
        </div>
      </div>
    </div>
    <div ref="end" class="end" aria-hidden="true" />
  </div>
</template>

<style scoped>
.wall { width: 100%; }
.columns { display: grid; grid-template-columns: repeat(var(--columns), 1fr); gap: 8px; align-items: start; }
.column { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.tile { position: relative; width: 100%; }
.thumb {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: var(--r-sm, 10px);
  overflow: hidden;
  cursor: zoom-in;
  background: color-mix(in srgb, var(--gold) 12%, transparent);
}
/* The tiny copy, blurred (and a little larger, so the blur's soft edge stays out of sight). */
.blur { position: absolute; inset: 0; background-size: cover; background-position: center; filter: blur(14px); transform: scale(1.15); }
.thumb img { position: relative; width: 100%; height: 100%; object-fit: cover; display: block; opacity: 0; transition: opacity 0.5s ease; }
.thumb img.shown { opacity: 1; }
.by {
  position: absolute;
  inset: auto 0 0;
  padding: 14px 8px 6px;
  font-size: 0.75em;
  color: #fff;
  background: linear-gradient(transparent, rgb(0 0 0 / 0.55));
  text-align: start;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.end { height: 1px; }
@media (prefers-reduced-motion: reduce) {
  .thumb img { transition: none; }
}
</style>

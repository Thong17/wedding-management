<script setup lang="ts">
import { computed } from 'vue'
import type { InviteImages, InviteLanguage, OutfitItem } from '@/invite/config'

/**
 * What to wear: the hosts' outfit items (a colour, an optional photo, a title per language) in one row that
 * scrolls sideways when there are more than fit. A photo opens full size (InvitationView's lightbox).
 */
const props = defineProps<{ items: OutfitItem[]; images: InviteImages; language: InviteLanguage }>()
const emit = defineEmits<{ openPhoto: [photos: string[], index: number] }>()

const shown = computed(() =>
  props.items.map((item) => ({
    ...item,
    photo: item.image != null ? (props.images[String(item.image)] ?? null) : null,
    // The title in the language shown, else the other one.
    title: (props.language === 'km' ? item.title_km || item.title_en : item.title_en || item.title_km) || '',
  })),
)
const photos = computed(() => shown.value.map((item) => item.photo).filter((url): url is string => !!url))
function open(photo: string | null) {
  if (photo) emit('openPhoto', photos.value, photos.value.indexOf(photo))
}
</script>

<template>
  <div class="outfit">
    <component
      :is="item.photo ? 'button' : 'div'"
      v-for="(item, i) in shown"
      :key="i"
      :type="item.photo ? 'button' : undefined"
      class="look"
      @click="open(item.photo)"
    >
      <span class="swatch" :style="{ background: item.color }">
        <img v-if="item.photo" :src="item.photo" alt="" loading="lazy" />
      </span>
      <span class="label">
        <span class="dot" :style="{ background: item.color }" />
        {{ item.title }}
      </span>
    </component>
  </div>
</template>

<style scoped>
/* One row; more than fit scroll sideways, each look snapping into place. It runs the invitation's full width
   (InviteCard gives it no inset), its ends fading out rather than cutting a look off; at rest the first look
   lines up with the content (the inset as padding and scroll-padding). */
.outfit {
  display: flex;
  gap: 12px;
  width: 100%;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  --inset: clamp(12px, 3.5cqi, 28px);
  padding: 4px var(--inset) 10px;
  scroll-padding-inline: var(--inset);
  -webkit-mask-image: linear-gradient(to right, transparent, #000 var(--inset), #000 calc(100% - var(--inset)), transparent);
  mask-image: linear-gradient(to right, transparent, #000 var(--inset), #000 calc(100% - var(--inset)), transparent);
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--gold) 50%, transparent) transparent;
}
/* Centred when the looks fit; from the start when they don't (justify-content: center would push the first one
   off the start, out of reach of the scroll). */
.look:first-child { margin-inline-start: auto; }
.look:last-child { margin-inline-end: auto; }
.look {
  flex: 0 1 clamp(110px, 34cqi, 160px);
  min-width: 110px; /* shrinks a little so two fit a phone; more than fit scroll */
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: center;
}
button.look { cursor: zoom-in; }
.swatch {
  display: block;
  aspect-ratio: 3 / 4;
  border-radius: var(--r-sm, 10px);
  overflow: hidden;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--gold) 45%, transparent);
}
.swatch img { width: 100%; height: 100%; object-fit: cover; display: block; }
.label { display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 0.9em; line-height: 1.3; }
.dot { flex: none; width: 12px; height: 12px; border-radius: 50%; corner-shape: round; box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 25%, transparent); }
</style>

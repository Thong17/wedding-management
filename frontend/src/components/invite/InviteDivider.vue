<!--
  A gold flourish between sections of the invitation, in the invitation's frame style (design.ornate_style,
  as for the ornate frames in src/invite/ornate.css). Takes its colour from --gold. With the Custom design's
  own divider (src/invite/customOrnaments.ts), that drawing instead, as a gold mask.
-->
<script setup lang="ts">
import { computed, inject } from 'vue'
import type { OrnateStyle } from '@/invite/config'
import { CUSTOM_DIVIDER } from '@/invite/customOrnaments'

withDefaults(defineProps<{ variant?: OrnateStyle }>(), { variant: 'royal' })
const custom = inject(CUSTOM_DIVIDER, computed(() => false))
</script>

<template>
  <span v-if="custom" class="divider divider-custom" aria-hidden="true" />
  <svg v-else class="divider" :class="`divider-${variant}`" viewBox="0 0 240 24" aria-hidden="true">
    <!-- Royal: lines to a diamond, with a wave through it and a bead at each side. -->
    <g v-if="variant === 'royal'">
      <path d="M8 12h86M146 12h86" stroke="currentColor" stroke-width="0.9" fill="none" />
      <path d="M120 4l8 8-8 8-8-8z" fill="currentColor" />
      <path d="M100 12q10-9 20 0q10 9 20 0" stroke="currentColor" stroke-width="1.1" fill="none" />
      <circle cx="94" cy="12" r="1.8" fill="currentColor" />
      <circle cx="146" cy="12" r="1.8" fill="currentColor" />
    </g>
    <!-- Khmer traditional: a kbach bloom (as on the frames), lines curling into scrolls at their ends. -->
    <g v-else-if="variant === 'khmer'">
      <path d="M14 14h82M144 14h82" stroke="currentColor" stroke-width="0.9" fill="none" />
      <path d="M14 14c-5 0-6-6-1-6c3 0 3 4 0.5 3.5M226 14c5 0 6-6 1-6c-3 0-3 4-0.5 3.5" stroke="currentColor" stroke-width="1" fill="none" stroke-linecap="round" />
      <circle cx="90" cy="14" r="1.6" fill="currentColor" />
      <circle cx="150" cy="14" r="1.6" fill="currentColor" />
      <g transform="translate(100 0)" fill="currentColor"><path d="M20 0.4C22.4 4.6 24.4 8.8 23.2 13.6C22.6 15.8 17.4 15.8 16.8 13.6C15.6 8.8 17.6 4.6 20 0.4Z"/><path d="M18.8 14.2C19.64 11.02 17.87 8.41 15.03 7.71C14 7.65 13.56 8.63 14.44 9.49C15.64 10.87 16.95 13.14 18.8 14.2Z"/><path d="M21.2 14.2C20.36 11.02 22.13 8.41 24.97 7.71C26 7.65 26.44 8.63 25.56 9.49C24.36 10.87 23.05 13.14 21.2 14.2Z"/><path d="M18.6 16.2C16.87 11.28 12.31 9.65 8.08 11.53C6.72 12.45 7.03 14.14 8.91 14.39C11.65 14.99 15.32 16.65 18.6 16.2Z"/><path d="M21.4 16.2C23.13 11.28 27.69 9.65 31.92 11.53C33.28 12.45 32.97 14.14 31.09 14.39C28.35 14.99 24.68 16.65 21.4 16.2Z"/><path d="M18.6 18.2C16.37 22.15 12.23 22.86 8.89 20.61C7.86 19.61 8.38 18.22 10.03 18.28C12.46 18.18 15.86 17.32 18.6 18.2Z"/><path d="M21.4 18.2C23.63 22.15 27.77 22.86 31.11 20.61C32.14 19.61 31.62 18.22 29.97 18.28C27.54 18.18 24.14 17.32 21.4 18.2Z"/><path d="M19.2 20C19.6 22.78 17.83 24.58 15.35 24.6C14.46 24.45 14.19 23.56 15.02 23.02C16.18 22.13 17.52 20.51 19.2 20Z"/><path d="M20.8 20C20.4 22.78 22.17 24.58 24.65 24.6C25.54 24.45 25.81 23.56 24.98 23.02C23.82 22.13 22.48 20.51 20.8 20Z"/><ellipse cx="20" cy="18.4" rx="3.2" ry="2.8"/><path d="M17.6 21.2Q20 24.4 22.4 21.2Z"/></g>
    </g>
    <!-- Chinese: a coin with a square hole between key frets, on a double line. -->
    <g v-else-if="variant === 'chinese'" fill="none" stroke="currentColor" stroke-linecap="square">
      <path d="M10 10.5h80M10 13.5h80M150 10.5h80M150 13.5h80" stroke-width="0.8" />
      <path d="M90 17V7h10v7h-5v-3" stroke-width="1.3" />
      <path d="M150 7v10h-10v-7h5v3" stroke-width="1.3" />
      <path fill="currentColor" stroke="none" fill-rule="evenodd" d="M120 4a8 8 0 1 1-0.01 0zM116.8 8.8h6.4v6.4h-6.4z" />
    </g>
    <!-- Minimal: one fine line and a dot. -->
    <g v-else-if="variant === 'minimal'">
      <path d="M50 12h62M128 12h62" stroke="currentColor" stroke-width="0.8" fill="none" />
      <circle cx="120" cy="12" r="1.8" fill="currentColor" />
    </g>
    <!-- Floral: a flower (as on the frames) with leafy stems curling out either side, on fine lines. -->
    <!-- Floral: in the Colorful tone, a pink flower with a golden heart, green leaves and stems (below). -->
    <g v-else-if="variant === 'floral'" class="floral" fill="currentColor">
      <path d="M20 12h50M170 12h50" stroke="currentColor" stroke-width="0.8" fill="none" />
      <path class="stem" d="M109 12c-8-6-18-6-24-1c-4 3.5-2 8 1.5 7c2.5-0.7 2-3.6-0.2-3.4M131 12c8-6 18-6 24-1c4 3.5 2 8-1.5 7c-2.5-0.7-2-3.6 0.2-3.4" stroke="currentColor" stroke-width="1" fill="none" stroke-linecap="round" />
      <path class="leaf" d="M104 9.4c-1-4-5-6-9-5.6c2.4 2 4.6 4.6 9 5.6ZM136 9.4c1-4 5-6 9-5.6c-2.4 2-4.6 4.6-9 5.6Z" opacity="0.7" />
      <path class="leaf" d="M96 9.6c-1.6 3.4-1.2 6.4 1 8.6c0.8-3 0.6-5.8-1-8.6ZM144 9.6c1.6 3.4 1.2 6.4-1 8.6c-0.8-3-0.6-5.8 1-8.6Z" opacity="0.7" />
      <g class="petals" transform="translate(120 12)" opacity="0.55">
        <ellipse v-for="a in 8" :key="a" cx="0" cy="-5" rx="2.6" ry="4.2" :transform="`rotate(${a * 45})`" />
      </g>
      <circle class="heart" cx="120" cy="12" r="2.2" />
      <circle cx="74" cy="12" r="1.4" /><circle cx="166" cy="12" r="1.4" />
    </g>
    <!-- Party: a five-point star between dotted lines, with confetti dashes either side. -->
    <!-- Party: in the Colorful tone, a lemon star with pastel confetti and dots (below). -->
    <g v-else-if="variant === 'party'" class="party" fill="currentColor">
      <path d="M24 12h56M160 12h56" stroke="currentColor" stroke-width="1.1" stroke-dasharray="1 5" stroke-linecap="round" fill="none" />
      <g stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none">
        <path class="c1" d="M90 8l6 3M150 8l-6 3" /><path class="c2" d="M96 16l-5 2M144 16l5 2" />
      </g>
      <path class="star" d="M120 2.5l2.6 6 6.4.5-4.9 4.2 1.5 6.3-5.6-3.4-5.6 3.4 1.5-6.3-4.9-4.2 6.4-.5z" />
      <circle class="d1" cx="104" cy="12" r="1.6" /><circle class="d2" cx="136" cy="12" r="1.6" />
    </g>
    <!-- Gala: a fleur-de-lis on gold scrolls (as on the frames' top), between fine lines with beads. -->
    <g v-else-if="variant === 'gala'" fill="currentColor">
      <path d="M10 16h66M164 16h66" stroke="currentColor" stroke-width="0.8" fill="none" />
      <circle cx="80" cy="16" r="1.3" /><circle cx="160" cy="16" r="1.3" />
      <g transform="translate(84 -2.75) scale(1.5)">
        <path d="M24 1C26.6 4 26.6 8.2 24 11C21.4 8.2 21.4 4 24 1Z" />
        <path d="M23 10.6C19 10.6 16 7.6 16.8 4.2C18.8 6.8 20.8 8.4 23 9.2Z" />
        <path d="M25 10.6C29 10.6 32 7.6 31.2 4.2C29.2 6.8 27.2 8.4 25 9.2Z" />
        <path d="M24 13.4L22.4 15.6H25.6Z" />
        <g fill="none" stroke="currentColor" stroke-linecap="round">
          <path d="M19.5 12.5H28.5" stroke-width="1.2" />
          <path d="M19.5 12.5C14.5 13.2 10.6 11.4 9.6 8.8C8.8 6.6 11.4 5.6 12.2 7.4M28.5 12.5C33.5 13.2 37.4 11.4 38.4 8.8C39.2 6.6 36.6 5.6 35.8 7.4" stroke-width="0.9" />
        </g>
      </g>
    </g>
    <!-- Modern: bold short bars either side of a small square. -->
    <g v-else>
      <path d="M40 12h66M134 12h66" stroke="currentColor" stroke-width="1" fill="none" />
      <path d="M92 12h14M134 12h14" stroke="currentColor" stroke-width="3" fill="none" />
      <rect x="115" y="7" width="10" height="10" fill="currentColor" />
    </g>
  </svg>
</template>

<style scoped>
.divider { width: min(240px, 70%); height: 24px; color: var(--gold); flex-shrink: 0; overflow: visible; }
/* The organizer's own drawing (--custom-divider and its width ÷ height, set on the invitation): 26px high,
   as wide as its proportions make it, up to 80% of the row. */
.divider-custom {
  display: block;
  height: 26px;
  width: min(calc(26px * var(--custom-divider-ratio, 10)), 80%);
  background: var(--gold);
  -webkit-mask: var(--custom-divider) center / contain no-repeat;
  mask: var(--custom-divider) center / contain no-repeat;
}
/* In the Original colors tone: the drawing as it is, in its own colours. */
.frames-custom-original .divider-custom {
  -webkit-mask: none;
  mask: none;
  background: var(--custom-divider) center / contain no-repeat;
}
/* Floral in the Colorful tone (a class on the invitation): the flower and leaves in their own colours,
   as on the frames (ornate.css); the lines stay gold. */
.frames-floral.frames-tone-colorful .floral .petals { fill: #eaa1b7; opacity: 0.85; }
.frames-floral.frames-tone-colorful .floral .heart { fill: #e3b552; }
.frames-floral.frames-tone-colorful .floral .leaf { fill: #86ad72; opacity: 0.9; }
.frames-floral.frames-tone-colorful .floral .stem { stroke: #6b985b; }
/* Party in the Colorful tone: rainbow pastels, as on its frames (ornate.css); the dotted lines stay gold. */
.frames-party.frames-tone-colorful .party .star { fill: #f2c94c; }
.frames-party.frames-tone-colorful .party .c1 { stroke: #f4a7c0; }
.frames-party.frames-tone-colorful .party .c2 { stroke: #9fd0f2; }
.frames-party.frames-tone-colorful .party .d1 { fill: #a8dcc0; }
.frames-party.frames-tone-colorful .party .d2 { fill: #c9b2ea; }
</style>

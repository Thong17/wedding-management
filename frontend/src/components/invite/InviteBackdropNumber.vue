<!--
  A luxury anniversary number rising behind the names (content.backdrop_number, e.g. "10", with
  content.backdrop_suffix, e.g. "th"): an oversized italic Playfair figure in shiny gold, gently embossed,
  with a raised italic suffix in a deeper gold, flowing gold ribbons, fine lines ending in flourishes, and
  sparkles and specks of gold. Its top shows solid above the title; its lower part lies behind the title,
  its gold fading out.

  Decorative only. Sits at the top of its parent (which must be position: relative and leave room above the
  names), sized by the parent's --backdrop-size, coloured from --gold. Tune with the --anniv-* variables
  below. Nothing when the number is empty.
-->
<script setup lang="ts">
import { onMounted, useId } from 'vue'
import { BACKDROP_FONT, loadBackdropFont } from '@/invite/fonts'

const props = defineProps<{ number: string; suffix?: string }>()
const id = useId()

// The public invite loads the font before showing (load.ts); the designer's preview loads it here.
onMounted(() => {
  if (props.number) void loadBackdropFont()
})

// Specks of gold (x, y, radius, opacity) and sparkles (x, y, scale), in the ornament's 400 × 160 box.
const SPECKS: [number, number, number, number][] = [
  [62, 96, 1.1, 0.7], [84, 40, 0.7, 0.5], [118, 22, 0.9, 0.6], [142, 118, 0.6, 0.4], [170, 10, 0.7, 0.5],
  [232, 14, 0.8, 0.6], [268, 30, 1.2, 0.8], [292, 116, 0.6, 0.45], [318, 64, 0.9, 0.6], [346, 30, 0.7, 0.5],
  [362, 100, 1, 0.65], [40, 64, 0.6, 0.4], [210, 4, 0.6, 0.45], [104, 76, 0.5, 0.35], [300, 90, 0.5, 0.35],
]
const SPARKLES: [number, number, number][] = [
  [292, 34, 1.15], [96, 50, 0.85], [252, 8, 0.7], [338, 92, 0.6], [128, 104, 0.55],
]
</script>

<template>
  <span v-if="number" class="anniv" :style="{ '--anniv-font': BACKDROP_FONT }" aria-hidden="true">
    <svg class="ornament" viewBox="0 0 400 160" preserveAspectRatio="xMidYMid meet">
      <defs>
        <!-- A ribbon of gold that fades in and out along its length. -->
        <linearGradient :id="`${id}-ribbon`" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style="stop-color: var(--anniv-gold-deep); stop-opacity: 0" />
          <stop offset="0.25" style="stop-color: var(--anniv-gold-deep)" />
          <stop offset="0.5" style="stop-color: var(--anniv-gold-bright)" />
          <stop offset="0.72" style="stop-color: var(--anniv-gold-champagne)" />
          <stop offset="1" style="stop-color: var(--anniv-gold-deep); stop-opacity: 0" />
        </linearGradient>
        <linearGradient :id="`${id}-line`" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" style="stop-color: var(--anniv-gold); stop-opacity: 0" />
          <stop offset="0.5" style="stop-color: var(--anniv-gold-champagne)" />
          <stop offset="1" style="stop-color: var(--anniv-gold); stop-opacity: 0" />
        </linearGradient>
        <radialGradient :id="`${id}-spark`">
          <stop offset="0" style="stop-color: #fffdf4" />
          <stop offset="0.45" style="stop-color: var(--anniv-gold-bright)" />
          <stop offset="1" style="stop-color: var(--anniv-gold); stop-opacity: 0" />
        </radialGradient>
        <filter :id="`${id}-glow`" x="-10%" y="-50%" width="120%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>

      <!-- Flowing ribbons sweeping behind the figure: each a glow, the ribbon, and a fine highlight. -->
      <g fill="none" stroke-linecap="round">
        <path d="M6 132C82 112 132 48 214 62S344 118 396 52" :stroke="`url(#${id}-ribbon)`" stroke-width="5" opacity="0.35" :filter="`url(#${id}-glow)`" />
        <path d="M6 132C82 112 132 48 214 62S344 118 396 52" :stroke="`url(#${id}-ribbon)`" stroke-width="1.5" />
        <path d="M10 129C86 109 134 47 214 59S346 114 392 52" :stroke="`url(#${id}-ribbon)`" stroke-width="0.45" opacity="0.9" />
        <path d="M394 140C320 126 268 66 196 76S66 122 8 78" :stroke="`url(#${id}-ribbon)`" stroke-width="1" opacity="0.6" />
      </g>

      <!-- Fine lines either side, each ending in a small curl, a bead between. -->
      <g fill="none" :stroke="`url(#${id}-line)`" stroke-linecap="round">
        <path d="M22 146H164M236 146H378" stroke-width="0.8" />
        <path d="M30 150H150M250 150H370" stroke-width="0.4" opacity="0.7" />
      </g>
      <g fill="none" class="flourish" stroke-width="0.9" stroke-linecap="round">
        <path d="M164 146c6 0 9-3.4 9-6.2c0-2.6-3.4-3.6-4.8-1.4c-1 1.6 0.4 3.2 1.8 2.6" />
        <path d="M236 146c-6 0-9-3.4-9-6.2c0-2.6 3.4-3.6 4.8-1.4c1 1.6-0.4 3.2-1.8 2.6" />
      </g>
      <path class="bead" d="M200 141.6L203.4 146L200 150.4L196.6 146Z" />

      <!-- Sparkles and specks of gold. -->
      <g v-for="([x, y, s], i) in SPARKLES" :key="`s${i}`" :transform="`translate(${x} ${y}) scale(${s})`">
        <circle r="5" :fill="`url(#${id}-spark)`" opacity="0.55" />
        <path d="M0-7L1.1-1.1L7 0L1.1 1.1L0 7L-1.1 1.1L-7 0L-1.1-1.1Z" :fill="`url(#${id}-spark)`" />
      </g>
      <circle v-for="([x, y, r, o], i) in SPECKS" :key="`p${i}`" class="speck" :cx="x" :cy="y" :r="r" :opacity="o" />
    </svg>

    <!-- The figure, three times over: a dark edge below, a light edge above (the emboss), and the metal; each
         fades out downwards, so only its top shows above the title. -->
    <span class="figure">
      <span class="layer shade">{{ number }}<sup v-if="suffix">{{ suffix }}</sup></span>
      <span class="layer lit">{{ number }}<sup v-if="suffix">{{ suffix }}</sup></span>
      <span class="layer metal">{{ number }}<sup v-if="suffix">{{ suffix }}</sup></span>
    </span>
  </span>
</template>

<style scoped>
.anniv {
  /* Gold shades, from the invitation's gold. */
  --anniv-gold: var(--gold);
  --anniv-gold-deep: color-mix(in srgb, var(--gold) 62%, #2a1a02);
  --anniv-gold-champagne: color-mix(in srgb, var(--gold) 55%, #f7e7c6);
  --anniv-gold-bright: color-mix(in srgb, var(--gold) 30%, #fffbea);
  /* How strong the figure is (its top 30% solid, then fading), and how bright the ornament around it. */
  --anniv-number-opacity: var(--backdrop-opacity, 1);
  --anniv-ornament-opacity: 0.9;

  position: absolute;
  left: 50%;
  top: var(--backdrop-top, 0);
  z-index: 0;
  width: min(100%, calc(var(--backdrop-size, 8rem) * 3.2));
  aspect-ratio: 5 / 2;
  transform: translateX(-50%);
  font-size: var(--backdrop-size, 8rem);
  pointer-events: none;
  user-select: none;
  /* No mask to fade it (a masked layer shows a faint box over the cover's background in Chrome): the
     figure's gold fades toward its foot instead, under the title. */
}
.ornament {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  opacity: var(--anniv-ornament-opacity);
}
.ornament .flourish { stroke: var(--anniv-gold-champagne); }
.ornament .bead,
.ornament .speck { fill: var(--anniv-gold-bright); }

/* The figure: Playfair Display italic, full-height numerals, centred near the top. */
.figure {
  position: absolute;
  left: 0;
  right: 0;
  top: 2%;
  display: grid;
  justify-content: center;
  font-family: var(--anniv-font);
  font-weight: 500;
  font-style: italic;
  font-variant-numeric: lining-nums;
  line-height: 0.86;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
.layer { grid-area: 1 / 1; }
/* The suffix: italic, about a quarter of the figure's height, at its top right. */
.layer sup {
  display: inline-block;
  margin-left: 0.03em;
  font-size: 0.26em;
  font-weight: 500;
  font-style: italic;
  line-height: 1;
  vertical-align: top;
  position: relative;
  top: 0.18em;
  letter-spacing: 0;
}
/* Every layer is painted through the text (background-clip), so it can fade out downwards: the figure's
   top shows, its lower part melts away behind the title. (Only the metal layer draws the suffix.) */
.layer,
.layer sup {
  color: transparent;
  -webkit-background-clip: text;
  background-clip: text;
}
.shade {
  opacity: var(--anniv-number-opacity);
  translate: 0.012em 0.022em;
  background-image: linear-gradient(180deg, rgb(0 0 0 / 0.6) 30%, transparent 62%);
}
.lit {
  opacity: calc(var(--anniv-number-opacity) * 0.3);
  translate: -0.006em -0.008em;
  background-image: linear-gradient(180deg, var(--anniv-gold-bright) 25%, transparent 50%);
}
.shade sup,
.lit sup { background-image: none; }
/* Shiny gold: bright and champagne around a warm gold band, solid over the top 30%, then fading out. */
.metal {
  opacity: var(--anniv-number-opacity);
  background-image: linear-gradient(
    176deg,
    var(--anniv-gold-bright) 0%,
    var(--anniv-gold-champagne) 12%,
    var(--anniv-gold) 22%,
    var(--anniv-gold-champagne) 30%,
    color-mix(in srgb, var(--anniv-gold-champagne) 55%, transparent) 46%,
    transparent 72%
  );
}
/* The suffix in a deeper, antique gold than the figure. */
.metal sup { background-image: linear-gradient(180deg, var(--anniv-gold), var(--anniv-gold-deep) 75%); }
</style>

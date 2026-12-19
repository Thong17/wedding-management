<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { contrastOn, initials, particleColor, particleCount, particleKinds, particleScale, type InviteConfig, type InviteImages, type InviteLanguage, type InviteOrnaments, type InviteText } from '@/invite/config'
import { maskUrl, readDrawing } from '@/invite/customOrnaments'
import { FONT_PAIRINGS, loadFonts } from '@/invite/fonts'
import type { InviteLabels } from '@/invite/labels'
import InviteBackdropNumber from './InviteBackdropNumber.vue'
import InviteEmblem from './InviteEmblem.vue'
import InviteParticles from './InviteParticles.vue'

/**
 * The invitation's cover, and the opening animation that takes it away. Tapping (or Enter / Space)
 * emits `open`; the parent then sets `mode` to 'opening', the animation plays, and `done` is emitted at
 * its end. 'closing' plays the same animation backwards (the cover comes back) and emits `closed`.
 * Styles: gatefold (two doors swing open in 3D), envelope (the flap lifts, the cover slides away),
 * fade. "Reduce motion" gets a short fade whatever the style.
 */
const props = defineProps<{
  config: InviteConfig
  /**
   * The couple's names (a birthday: the honoree, then a milestone line) and the cover heading, in the language
   * shown (`language`).
   */
  names: Pick<InviteText, 'partner1' | 'partner2'> & Partial<Pick<InviteText, 'cover_title'>> & { language?: InviteLanguage }
  /** The guest's name from the link, per language; shown in place of "Our honoured guest". */
  guestName?: { en?: string; km?: string } | null
  images: InviteImages
  /** The invite's SVG drawings, id → markup (the guest-name card is one). */
  ornaments?: InviteOrnaments | null
  labels: InviteLabels
  namesFont: string
  fontsReady: boolean
  mode: 'idle' | 'opening' | 'closing'
  /**
   * Its words only, standing still in the page: the welcome screen a library opening animation ends on (over
   * its end scene, the invitation below it). No cover colour, frame or tap to open; they come in with the
   * invitation's text entrance (design.reveal_effect) once `shown`.
   */
  still?: boolean
  shown?: boolean
  /** The welcome screen: show its "scroll for more" cue (once the guest may scroll on). */
  cue?: boolean
  /** The welcome screen being left for the animation again (scrolling up): its words go, the entrance reversed. */
  leaving?: boolean
}>()
const emit = defineEmits<{ open: []; done: []; closed: [] }>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
// How long each opening / closing takes (ms), matching the CSS below. The gatefold opens faster than it
// closes: the doors are gone well before the end of their swing, so the card is ready sooner.
const OPEN_DURATION = { gatefold: 1850, envelope: 2300, fade: 1500 } as const
const CLOSE_DURATION = { gatefold: 2300, envelope: 2300, fade: 1500 } as const

const anim = computed(() => props.config.animation)
// The heading at the top: the organizer's words, or the default; its size per language; its font (a font
// pairing's names font, or as before).
const lang = computed(() => props.names.language ?? props.config.content.language)
const heading = computed(() => props.names.cover_title || props.labels.invitation)
// "Our honoured guest", or the guest's name from the link: in the language shown, else the other language's.
const guestLine = computed(() => {
  const names = props.guestName ?? {}
  const own = lang.value === 'km' ? names.km : names.en
  const other = lang.value === 'km' ? names.en : names.km
  return own || other || props.labels.honouredGuest
})
// The heading's font in the language shown (each language has its own).
const headingFontChoice = computed(() => (lang.value === 'km' ? props.config.design.cover_title_font_km : props.config.design.cover_title_font_en))
const headingFont = computed(() => {
  const font = headingFontChoice.value
  if (!font || font === 'default') return undefined
  const pairing = FONT_PAIRINGS[font]
  return lang.value === 'en' && pairing.latin ? pairing.latin.names : pairing.names
})
const headingStyle = computed(() => ({
  '--heading-scale': (lang.value === 'km' ? props.config.design.cover_title_size_km : props.config.design.cover_title_size_en) / 100,
  fontFamily: headingFont.value,
}))
// A font of its own: load it (the public invite also loads it before showing; see load.ts).
watch(
  headingFontChoice,
  (font) => {
    if (font && font !== 'default') void loadFonts(font)
  },
  { immediate: true },
)
// A library animation ("sequence") plays in InviteSequence; should the cover show meanwhile (its frames not
// known yet), it opens as "fade".
const opening = computed(() => (anim.value.style === 'sequence' ? 'fade' : anim.value.style))
const style = computed(() => (props.still ? 'still' : reduced ? 'reduced' : opening.value))
const coverImage = computed(() => (anim.value.cover_image != null ? props.images[String(anim.value.cover_image)] : null))
// The organizer's own card for the guest's name (a picture or SVG), and how much a long name shrinks to fit it.
const guestCard = computed(() => (anim.value.cover_guest_card != null ? props.images[String(anim.value.cover_guest_card)] ?? null : null))
// The card as a drawing (an SVG, or a picture wrapped in one): shown in its own colours or as a gold mask.
const cardDrawing = computed(() => {
  const id = anim.value.cover_guest_card
  const markup = id != null ? props.ornaments?.[String(id)] : undefined
  return markup ? readDrawing(markup) : null
})
const cardStyle = computed(() => {
  const drawing = cardDrawing.value
  return {
    '--card-size': anim.value.cover_guest_card_size,
    '--name-y': anim.value.cover_guest_name_y,
    ...(drawing && {
      '--card': maskUrl(drawing, false, false, anim.value.cover_guest_card_tone === 'original'),
      '--card-ratio': String(drawing.ratio),
    }),
  }
})
// The guest's name size, apart from the card's (both copies of the guest lines, so the gatefold seal stays put).
const guestStyle = computed(() => ({ '--guest-scale': anim.value.cover_guest_name_size / 100 }))
const guestFit = computed(() => Math.max(0.55, Math.min(1, 16 / guestLine.value.length)))
const emblemImage = computed(() => (anim.value.emblem_image != null ? props.images[String(anim.value.emblem_image)] : null))
const ink = computed(() => contrastOn(anim.value.cover_color))
const pair = computed(() => initials(props.names, props.config.template))
// A birthday's or party's second line is a milestone ("1st birthday") or subtitle: smaller, without the "&".
const birthday = computed(() => props.config.template !== 'classic')
const names = computed(() => [props.names.partner1, props.names.partner2].filter(Boolean))
// With a backdrop number, names written in Latin letters keep the English line spacing in Khmer too, so the
// number sits the same in both languages (the taller Khmer spacing is for Khmer script, whose vowels and
// subscripts stack above and below the line). Without one, nothing changes.
const latinNames = computed(() => !!props.config.content.backdrop_number && !/[\u1780-\u17FF\u19E0-\u19FF]/.test(names.value.join('')))
const moving = computed(() => props.mode !== 'idle')
// Gatefold: always two doors (the seal sits whole above where they meet, .seal-layer).
const leaves = computed(() =>
  style.value === 'gatefold' ? (['left', 'right'] as const) : (['whole'] as const),
)

let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.mode,
  (mode) => {
    clearTimeout(timer)
    if (mode === 'idle') return
    const ms = reduced ? 450 : (mode === 'opening' ? OPEN_DURATION : CLOSE_DURATION)[opening.value]
    timer = setTimeout(() => (mode === 'opening' ? emit('done') : emit('closed')), ms)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))

/*
 * Envelope: the flap's point ends exactly at the seal's centre, so the seal always covers it whatever the
 * screen and however the names and lines above and below move the seal. Measured, and again on resize.
 */
const root = ref<HTMLElement | null>(null)
const flapTip = ref<number | null>(null)
function measureFlap() {
  const cover = root.value
  const seal = cover?.querySelector<HTMLElement>('.face .seal')
  if (!cover || !seal || style.value !== 'envelope' || !seal.offsetHeight) return
  // Layout offsets, not the on-screen box: those ignore the animations (the envelope sliding away, the
  // seal breathing), which would otherwise be measured into the flap.
  let top = seal.offsetHeight / 2
  for (let el: HTMLElement | null = seal; el && el !== cover; el = el.offsetParent as HTMLElement | null) top += el.offsetTop
  flapTip.value = Math.round(top)
}
let resizes: ResizeObserver | null = null
onMounted(() => {
  measureFlap()
  if (typeof ResizeObserver === 'undefined' || !root.value) return
  resizes = new ResizeObserver(() => measureFlap())
  resizes.observe(root.value)
  root.value.querySelectorAll('.face .center').forEach((el) => resizes!.observe(el))
})
watch([style, () => props.fontsReady, names], () => nextTick(measureFlap))
onBeforeUnmount(() => resizes?.disconnect())

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    if (!moving.value) emit('open')
  }
}
</script>

<template>
  <div
    ref="root"
    class="cover"
    :class="[
      `style-${style}`,
      { opening: mode === 'opening', closing: mode === 'closing', still, shown, leaving: still && leaving },
      still && `welcome-${config.design.reveal_effect}`,
      still && config.design.reveal_sequence === false && 'welcome-together',
    ]"
    :style="{
      '--flap-tip': flapTip != null ? `${flapTip}px` : undefined,
      '--cover': still ? config.design.background : anim.cover_color,
      '--ink': still ? config.design.text_color : ink,
      '--gold': config.design.accent,
    }"
    v-bind="still ? {} : { role: 'button', tabindex: 0, 'aria-label': labels.tapToOpen }"
    @click="!still && !moving && emit('open')"
    @keydown="!still && onKey($event)"
  >
    <div v-for="leaf in leaves" :key="leaf" class="leaf" :class="`leaf-${leaf}`">
      <!-- The same face in every leaf; each gatefold door shows its half of it. -->
      <div class="panel">
      <div class="face">
        <template v-if="!still">
          <div class="texture" />
          <img v-if="coverImage" class="cover-image" :src="coverImage" alt="" />
        </template>
        <!-- The cover's frame, with the corner and top ornaments of the invitation's frame style (ornate.css);
             the corners sit as far from the border as on the card (design.ornate_spacing). -->
        <div v-if="!still" class="frame" :style="{ '--ornate-spacing': config.design.ornate_spacing }"><span class="ornate-corners" /><span class="ornate-top" /></div>
        <!-- Envelope: the flap, under the seal that closes it. -->
        <div v-if="style === 'envelope'" class="flap" />
        <div class="center">
          <p class="eyebrow" :class="{ ready: fontsReady, 'own-font': !!headingFont }" :style="headingStyle">{{ heading }}</p>
          <!-- Gatefold: the seal is drawn whole above the doors (.seal-layer); here it only holds its place. -->
          <div v-if="anim.emblem !== 'none'" class="seal" :class="{ placeholder: style === 'gatefold' }">
            <InviteEmblem
              :kind="anim.emblem"
              :initials="pair"
              :image-url="emblemImage"
              :accent="config.design.accent"
              :wax="anim.cover_color"
              :names-font="namesFont"
            />
          </div>
          <!-- Stacked like the card's: groom, &, bride. -->
          <p v-if="names.length" class="names" :class="{ ready: fontsReady, 'with-backdrop': !!config.content.backdrop_number, latin: latinNames }" :style="{ fontFamily: namesFont }">
            <!-- A big gold number rising behind the names (e.g. "10th"), when the organizer sets one. -->
            <InviteBackdropNumber :number="config.content.backdrop_number" :suffix="config.content.backdrop_suffix" />
            <template v-for="(name, i) in names" :key="i">
              <span v-if="i && !birthday" class="amp">{{ labels.and }}</span>
              <span class="name" :class="{ milestone: i && birthday }">{{ name }}</span>
            </template>
          </p>
          <!-- Below the names: "cordially invite" (small), "our honoured guest" (large). -->
          <!-- Turned off: hidden but still taking its room, so the seal and names stay where they were. -->
          <div class="guest" :class="{ ready: fontsReady, off: !config.animation.cover_guest }" :style="guestStyle" :aria-hidden="!config.animation.cover_guest || undefined">
            <p class="guest-invite">{{ labels.greetingTitle }}</p>
            <!-- The organizer's own card with the name in its middle, or the name in an ornate frame. -->
            <div v-if="guestCard || cardDrawing" class="guest-card" :class="`tone-${anim.cover_guest_card_tone}`" :style="cardStyle">
              <span v-if="cardDrawing" class="card-art" />
              <img v-else :src="guestCard!" alt="" />
              <p class="guest-title" :style="{ '--fit': guestFit }">{{ guestLine }}</p>
            </div>
            <p v-else class="guest-title invite-frame invite-ornate">{{ guestLine }}</p>
          </div>
        </div>
      </div>
        <!-- Gatefold: the front darkens as the door turns away from the light. -->
        <div v-if="leaf !== 'whole'" class="door-shade" />
      </div>
      <!-- Gatefold: a door is a slab, not a sheet: its inner edge (the thickness) and its back. -->
      <template v-if="leaf !== 'whole'">
        <div class="door-edge" />
        <div class="door-back"><span class="door-moulding" /></div>
      </template>
    </div>
    <!-- Gatefold: the seal sits whole over the seam between the doors, and sinks away before they open.
         Laid out exactly like the doors' faces (the other lines kept, invisible) so it sits in place. -->
    <div v-if="style === 'gatefold'" class="center seal-layer" aria-hidden="true">
      <p class="eyebrow" :class="{ 'own-font': !!headingFont }" :style="headingStyle">{{ heading }}</p>
      <div v-if="anim.emblem !== 'none'" class="seal">
        <InviteEmblem
          :kind="anim.emblem"
          :initials="pair"
          :image-url="emblemImage"
          :accent="config.design.accent"
          :wax="anim.cover_color"
          :names-font="namesFont"
        />
      </div>
      <!-- With a backdrop number the names take more room (as on the faces), so the seal stays over the seam. -->
      <p v-if="names.length" class="names" :class="{ 'with-backdrop': !!config.content.backdrop_number, latin: latinNames }" :style="{ fontFamily: namesFont }">
        <template v-for="(name, i) in names" :key="i">
          <span v-if="i && !birthday" class="amp">{{ labels.and }}</span>
          <span class="name" :class="{ milestone: i && birthday }">{{ name }}</span>
        </template>
      </p>
      <div class="guest" :style="guestStyle">
        <p class="guest-invite">{{ labels.greetingTitle }}</p>
        <div v-if="guestCard || cardDrawing" class="guest-card" :class="`tone-${anim.cover_guest_card_tone}`" :style="cardStyle">
          <span v-if="cardDrawing" class="card-art" />
          <img v-else :src="guestCard!" alt="" />
          <p class="guest-title" :style="{ '--fit': guestFit }">{{ guestLine }}</p>
        </div>
        <p v-else class="guest-title invite-frame invite-ornate">{{ guestLine }}</p>
      </div>
    </div>
    <template v-if="!still">
      <InviteParticles v-if="anim.particles" :color="particleColor(config, '#f0d488')" :burst="moving" :kinds="particleKinds(config)" :count="particleCount(config, 70)" :scale="particleScale(config, 1)" />
      <p class="hint" :class="{ ready: fontsReady }">{{ labels.tapToOpen }}</p>
    </template>
    <!-- The welcome screen: the invitation continues below. -->
    <p v-else class="scroll-cue" :class="{ ready: cue }" aria-hidden="true">
      <span>{{ labels.scrollForMore }}</span>
      <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
    </p>
  </div>
</template>

<style scoped>
.cover {
  position: absolute;
  inset: 0;
  z-index: 5;
  cursor: pointer;
  perspective: 1300px;
  color: var(--ink);
  outline: none;
  -webkit-tap-highlight-color: transparent;
  /* How thick the gatefold doors are. */
  --door-depth: clamp(14px, 3.4cqi, 26px);
}
.cover:focus-visible .seal { filter: drop-shadow(0 0 14px var(--gold)); }

/* A leaf is the whole cover, or one gatefold door: a 3D slab whose front (.panel) shows its half of the
   face, with its inner edge and its back (only seen once it swings past side-on). */
.leaf { position: absolute; inset: 0; transform-style: preserve-3d; }
/* The doors overlap by 1px in the middle: two exact halves leave a hairline gap on screens whose width
   is an odd number of pixels (the half-pixel edges are blended with what is behind). Each face is the
   cover's full width (100cqi, the invitation's width), pinned to its outer side, so both line up exactly. */
.leaf-left { right: calc(50% - 1px); transform-origin: left center; }
.leaf-right { left: calc(50% - 1px); transform-origin: right center; }
.panel { position: absolute; inset: 0; overflow: hidden; backface-visibility: hidden; }
.face { position: absolute; inset: 0; background: var(--cover); }
.leaf-left .face { right: auto; width: 100cqi; }
.leaf-right .face { left: auto; width: 100cqi; }

/* The door's thickness: a strip at its inner edge, turned to face the opening, so it shows as the door
   swings: the cover color in deep shadow, with a gold trim along the front and back. */
.door-edge {
  position: absolute;
  top: 0;
  bottom: 0;
  width: var(--door-depth);
  background:
    linear-gradient(to right, var(--gold) 0 2px, transparent 2px calc(100% - 2px), var(--gold) calc(100% - 2px)),
    linear-gradient(to right, color-mix(in srgb, var(--cover) 55%, #000), color-mix(in srgb, var(--cover) 80%, #000) 50%, color-mix(in srgb, var(--cover) 45%, #000));
  backface-visibility: hidden;
}
/* Turned to face the gap between the doors (so it shows as they swing towards the guest), and set back
   by the door's thickness: the front stays where the cover was, the slab goes behind it. */
.leaf-left .door-edge { right: 0; transform-origin: right center; transform: translateZ(calc(var(--door-depth) * -1)) rotateY(90deg); }
.leaf-right .door-edge { left: 0; transform-origin: left center; transform: translateZ(calc(var(--door-depth) * -1)) rotateY(-90deg); }
/* The back of the door: darker, with a carved gold panel. */
.door-back {
  position: absolute;
  inset: 0;
  transform: translateZ(calc(var(--door-depth) * -1)) rotateY(180deg);
  backface-visibility: hidden;
  background:
    radial-gradient(ellipse at 50% 40%, rgb(255 255 255 / 0.06), transparent 70%),
    color-mix(in srgb, var(--cover) 70%, #000);
}
.door-moulding {
  position: absolute;
  inset: 9% 14%;
  border: 2px solid color-mix(in srgb, var(--gold) 55%, transparent);
  box-shadow: inset 0 0 0 6px color-mix(in srgb, var(--cover) 70%, #000), inset 0 0 0 7px color-mix(in srgb, var(--gold) 30%, transparent);
}
/* The seal above the doors (gatefold): only the seal shows; the rest only keeps it in place. */
.seal-layer { pointer-events: none; z-index: 3; }
.seal-layer .eyebrow, .seal-layer .names, .seal-layer .guest { visibility: hidden; }
.seal.placeholder { visibility: hidden; animation: none; }

/* Shadow falling on the front as the door turns away from the light. */
.door-shade { position: absolute; inset: 0; background: #000; opacity: 0; pointer-events: none; }
.leaf-left .door-shade { background: linear-gradient(to right, rgb(0 0 0 / 0.2), #000); }
.leaf-right .door-shade { background: linear-gradient(to left, rgb(0 0 0 / 0.2), #000); }

/* Velvet depth and a soft damask glow, so a plain color still looks rich. */
.texture {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse at 50% 42%, rgb(255 255 255 / 0.13), transparent 60%),
    radial-gradient(ellipse at 50% 120%, rgb(0 0 0 / 0.45), transparent 60%),
    repeating-radial-gradient(circle at 50% 50%, rgb(255 255 255 / 0.025) 0 2px, transparent 2px 9px);
}
/* Floral: the rings in the cover's text colour (dark on a light cover, light on a dark one), faintly, so
   they still show on a bright cover, where white ones vanish. */
.frames-floral .texture {
  background:
    radial-gradient(ellipse at 50% 42%, rgb(255 255 255 / 0.13), transparent 60%),
    radial-gradient(ellipse at 50% 120%, rgb(0 0 0 / 0.45), transparent 60%),
    repeating-radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--ink) 2%, transparent) 0 2px, transparent 2px 9px);
}
.cover-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.cover-image + .frame::before {
  content: '';
  position: absolute;
  inset: -28px;
  background: linear-gradient(to bottom, rgb(0 0 0 / 0.15), rgb(0 0 0 / 0.45));
  z-index: -1;
}
.frame {
  position: absolute;
  inset: clamp(14px, 4%, 28px);
  border: 1px solid color-mix(in srgb, var(--gold) 75%, transparent);
  box-shadow: inset 0 0 0 5px color-mix(in srgb, var(--cover) 92%, transparent), inset 0 0 0 6px color-mix(in srgb, var(--gold) 45%, transparent);
  isolation: isolate;
}
/* The frame's ornaments, in the invitation's frame style. On the cover the "paper" is the cover colour. */
/* Above the envelope's flap, so the flap never hides the frame and its ornaments. */
.frame { --paper: var(--cover); z-index: 1; }
.frame .ornate-corners { --ornate-inset: 6px; --ornate-corner: clamp(34px, 10cqi, 64px); }
.frame .ornate-top { --ornate-top-scale: 2.2; }
/* Floral D (Damask): a much shorter reach on the cover, which fills the screen (its corners would grow
   very big); the card keeps the usual one (ornate.css). */
.frames-floral-d .frame .ornate-corners { --damask-reach: calc(var(--ornate-corner) * 5); }

.center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: clamp(14px, 3vh, 26px);
  padding: 40px 24px;
  text-align: center;
}
/* The heading ("Wedding invitation"): large, across the top of the cover, above the seal and the names. */
.eyebrow {
  position: absolute;
  top: clamp(52px, 11%, 104px);
  left: 28px;
  right: 28px;
  margin: 0;
  font-family: 'Cormorant Garamond', 'Apple Khmer', 'Suwannaphum', serif;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  font-size: calc(clamp(1.45rem, 6.5cqi, 2.5rem) * var(--heading-scale, 1));
  line-height: 1.5;
  color: var(--gold);
  text-shadow: 0 2px 12px rgb(0 0 0 / 0.35);
}
.eyebrow:lang(km) { font-size: calc(clamp(1.9rem, 8cqi, 2.9rem) * var(--heading-scale, 1)); line-height: 1.7; }
/* In a font of its own (cover_title_font_km / _en): as written, not in spaced capitals. */
.eyebrow.own-font { text-transform: none; letter-spacing: 0.02em; font-weight: 500; }
.seal { width: clamp(80px, 21vmin, 128px); aspect-ratio: 1; animation: seal-breathe 3.2s ease-in-out infinite; }
/* The names stacked as on the card (groom, &, bride); their size follows the names size setting. */
.names {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.05em;
  line-height: 1.2;
  color: var(--ink);
  text-shadow: 0 2px 14px rgb(0 0 0 / 0.35);
}
/* The big backdrop number (InviteBackdropNumber): about three times the names. */
.names {
  position: relative;
  --backdrop-size: calc(clamp(1.8rem, 7.5cqi, 3rem) * var(--cover-names-scale, var(--names-scale, 1)) * 3.4);
}
/* With a backdrop number: room above the names for its top half. */
.names.with-backdrop { padding-top: calc(var(--backdrop-size) * 0.4); }
.names .name, .names .amp { position: relative; z-index: 1; }
.names .name { font-size: calc(clamp(1.8rem, 7.5cqi, 3rem) * var(--cover-names-scale, var(--names-scale, 1))); font-weight: 500; }
.names .name.milestone { font-size: calc(clamp(1rem, 4cqi, 1.5rem) * var(--cover-names-scale, var(--names-scale, 1))); color: var(--gold); letter-spacing: 0.06em; }
.names .amp { font-size: calc(clamp(1.1rem, 4.2cqi, 1.7rem) * var(--cover-names-scale, var(--names-scale, 1))); color: var(--gold); font-style: italic; }
/* Khmer stacks vowels and subscripts above and below the line: more room, so the lines don't overlap. */
.names:lang(km):not(.latin) { line-height: 1.75; gap: 0.2em; }
/* Below the names: a small "cordially invite", then "our honoured guest" large, in gold. */
.guest { display: flex; flex-direction: column; align-items: center; gap: 10px; }
/* "Show guest name" off: invisible, but its room kept so the cover's layout doesn't move. */
.guest.off { visibility: hidden; }
/* "Our honoured guest" in an ornate frame of the invitation's style, on the cover colour. */
.guest-title.invite-frame {
  --paper: var(--cover);
  --ornate-corner: 16px;
  --ornate-inset: 4px;
  padding: 8px clamp(34px, 10cqi, 48px) 6px;
  /* Only the ornaments (corners and top): no border, card, line or shadow. */
  border: 0;
  background: none;
  box-shadow: none;
}
/* Floral boxes get paper cut to their notches and a shadow (ornate.css): not here, on the cover. */
.frames-floral .guest-title.invite-frame {
  /* Its flowers a little larger (Damask's more, and its vines may reach further up the short sides;
     the others' corner clusters would otherwise meet on so short a box). */
  --ornate-corner: 18px;
  --damask-cap: 70%;
  background: none !important;
  filter: none;
}
.frames-floral-d .guest-title.invite-frame { --ornate-corner: 21px; }
/* Nor their notched double line: the flowers only. */
.frames-floral .guest-title.invite-ornate::before {
  --edge: linear-gradient(transparent, transparent);
  --floral-notch-tl: linear-gradient(transparent, transparent);
  --floral-notch-tr: linear-gradient(transparent, transparent);
  --floral-notch-bl: linear-gradient(transparent, transparent);
  --floral-notch-br: linear-gradient(transparent, transparent);
}
.guest p { margin: 0; font-family: 'Cormorant Garamond', 'Apple Khmer', 'Suwannaphum', serif; }
.guest-invite { font-size: clamp(0.85rem, 3.2cqi, 1.1rem); letter-spacing: 0.08em; color: color-mix(in srgb, var(--ink) 85%, transparent); }
.guest-title {
  font-size: calc(clamp(1.4rem, 6cqi, 2.2rem) * var(--guest-scale, 1));
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.04em;
  color: var(--gold);
  text-shadow: 0 2px 12px rgb(0 0 0 / 0.35);
  /* A guest's name from the link can be long: it wraps, centred, inside the frame. */
  max-width: 86cqi;
  overflow-wrap: anywhere;
  text-align: center;
}
.guest:lang(km) p { letter-spacing: 0; line-height: 1.8; }
/* The organizer's own card (animation.cover_guest_card), with the guest's name on it in gold; a long name
   wraps and shrinks (--fit) to stay inside the card's middle. Its width is --card-size % of the cover's
   (up to 5.75px per %, 460px at the default 80). The name has its own size, from the cover's width and the
   organizer's --guest-scale (not the card's), and moves up or down by --name-y % of the card's height. Its tone: its own colours, or a mask painted in gold or foil
   (dark parts gold, white and transparent empty), as the Custom frame pieces. */
.guest-card {
  position: relative;
  width: min(calc(var(--card-size, 80) * 1cqi), calc(var(--card-size, 80) * 5.75px));
}
.guest-card img { display: block; width: 100%; height: auto; pointer-events: none; user-select: none; }
.card-art { display: block; width: 100%; aspect-ratio: var(--card-ratio, 3); }
.tone-original .card-art { background: var(--card) center / contain no-repeat; }
.tone-gold .card-art,
.tone-foil .card-art {
  background: var(--gold);
  -webkit-mask: var(--card) center / contain no-repeat;
  mask: var(--card) center / contain no-repeat;
}
/* Gold foil: a metallic sweep made from the invitation's gold, as the frames' Premium tone. */
.tone-foil .card-art {
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--gold) 62%, #3a2a08) 0%,
    color-mix(in srgb, var(--gold) 50%, #fff6d8) 26%,
    var(--gold) 44%,
    color-mix(in srgb, var(--gold) 66%, #4a3509) 62%,
    color-mix(in srgb, var(--gold) 45%, #fffbe8) 82%,
    color-mix(in srgb, var(--gold) 78%, #5a420c) 100%
  );
}
.tone-foil { filter: drop-shadow(0 0 6px color-mix(in srgb, var(--gold) 30%, transparent)); }
.guest-card .guest-title {
  position: absolute;
  inset: calc(12% + var(--name-y, 0) * 1%) 14% calc(12% - var(--name-y, 0) * 1%);
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: none;
  font-size: calc(clamp(1rem, 7.2cqi, 2.2rem) * var(--fit, 1) * var(--guest-scale, 1));
  line-height: 1.3;
  /* The cover's deep shadow is for words on the cover colour; on a card only a light one. */
  text-shadow: 0 1px 2px rgb(0 0 0 / 0.18);
}
/* Floral: the gold words (heading, "&", "honoured guest") mixed toward the cover's contrast colour, so
   they read on a light cover (a deeper gold) as well as a dark one (a brighter gold); their glow from
   the cover colour, so it stays soft on a light cover. */
.frames-floral .eyebrow,
.frames-floral .names .amp,
.frames-floral .guest-title {
  color: color-mix(in srgb, var(--gold) 62%, var(--ink));
  text-shadow: 0 2px 12px color-mix(in srgb, var(--cover) 45%, rgb(0 0 0 / 0.35));
}
.frames-floral .names { text-shadow: 0 2px 14px color-mix(in srgb, var(--cover) 45%, rgb(0 0 0 / 0.35)); }
/* Floral: the cover's flowers (the frame's corners and those around "honoured guest") in the same
   contrast-mixed gold, so they show on a light cover too. */
.frames-floral:not(.frames-tone-colorful) .frame .ornate-corners,
.frames-floral:not(.frames-tone-colorful) .guest-title.invite-ornate::before { background: color-mix(in srgb, var(--gold) 62%, var(--ink)); }
.hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: clamp(36px, 8%, 64px);
  margin: 0;
  text-align: center;
  font-family: 'Cormorant Garamond', 'Apple Khmer', 'Suwannaphum', serif;
  font-size: 0.95rem;
  letter-spacing: 0.08em;
  color: color-mix(in srgb, var(--ink) 80%, transparent);
  animation: hint-pulse 2.4s ease-in-out infinite;
}
/* Text waits for its font so it never shows in a fallback first. */
.eyebrow, .names, .guest, .hint { opacity: 0; transition: opacity 0.6s ease; }
.eyebrow.ready, .names.ready, .guest.ready { opacity: 1; }
.hint.ready { opacity: 1; }
.opening .hint, .closing .hint { opacity: 0; transition-duration: 0.3s; }
.eyebrow:lang(km), .hint:lang(km) { letter-spacing: 0; text-transform: none; }

@keyframes seal-breathe {
  50% { transform: scale(1.035); filter: drop-shadow(0 0 18px color-mix(in srgb, var(--gold) 55%, transparent)); }
}
@keyframes hint-pulse { 50% { opacity: 0.45; } }

/* Gatefold: the emblem sinks away from the seam first; then the heavy doors swing open in 3D (darkening
   as they turn from the light) and, at the end of the swing, slide out past the sides while the cover
   fades, so nothing lingers. Total 1.85s (OPEN_DURATION.gatefold). */
.opening.style-gatefold .seal-layer .seal { animation: seal-sink 0.6s ease-in forwards; }
/* Two movements, each with one smooth curve, overlapping: the swing (rotate) and, starting partway
   through it, the slide out past the side (translate). Kept as separate properties so neither has to
   change pace to fit the other, which is what made a single keyframed movement feel jerky.
   Tune: the swing is DOOR_TURN, the slide starts at DOOR_SLIDE_AT and takes DOOR_SLIDE. */
.style-gatefold {
  --door-turn: 1.5s;
  --door-slide-at: 1.05s;
  --door-slide: 0.8s;
}
.opening.style-gatefold .leaf-left {
  animation:
    door-turn-left var(--door-turn) cubic-bezier(0.45, 0, 0.35, 1) 0.55s forwards,
    door-slide-left var(--door-slide) cubic-bezier(0.6, 0, 0.8, 0.6) var(--door-slide-at) forwards;
}
.opening.style-gatefold .leaf-right {
  animation:
    door-turn-right var(--door-turn) cubic-bezier(0.45, 0, 0.35, 1) 0.55s forwards,
    door-slide-right var(--door-slide) cubic-bezier(0.6, 0, 0.8, 0.6) var(--door-slide-at) forwards;
}
.opening.style-gatefold .door-shade { animation: door-shade var(--door-turn) cubic-bezier(0.45, 0, 0.35, 1) 0.55s forwards; }
/* Zoom: as the doors part, the view moves in through them (the cover grows), then it fades. */
.opening.style-gatefold {
  animation:
    cover-zoom 1.3s cubic-bezier(0.5, 0, 0.7, 1) 0.55s forwards,
    cover-out 0.45s ease-in 1.4s forwards;
}
@keyframes cover-zoom { to { transform: scale(1.2); } }
@keyframes seal-sink {
  to { opacity: 0; transform: translateY(28px) scale(0.9); }
}
@keyframes door-shade {
  60% { opacity: 0.55; }
  to { opacity: 0.7; }
}
@keyframes seal-flare {
  40% { transform: scale(1.12); filter: drop-shadow(0 0 30px var(--gold)) brightness(1.25); }
  100% { transform: scale(1.05); filter: drop-shadow(0 0 22px var(--gold)) brightness(1.1); }
}
/* The swing and the slide, as the rotate and translate properties (applied as translate, then rotate). */
@keyframes door-turn-left { from { rotate: y 0deg; } to { rotate: y -105deg; } }
@keyframes door-turn-right { from { rotate: y 0deg; } to { rotate: y 105deg; } }
@keyframes door-slide-left { from { translate: 0 0; } to { translate: -115% 0; } }
@keyframes door-slide-right { from { translate: 0 0; } to { translate: 115% 0; } }

/* Envelope: the flap lifts, the seal fades, and the envelope slides away below. */
.flap {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  /* Down to the seal's centre (measured), so the seal hides the point. */
  height: var(--flap-tip, 46%);
  background: linear-gradient(to bottom, color-mix(in srgb, var(--cover) 82%, #000), var(--cover));
  /* Full width down the sides, then two curved edges sweeping in to the point behind the seal. */
  clip-path: polygon(0 0, 100% 0, 100% 56%, 96.83% 59.94%, 93.59% 63.76%, 90.3% 67.45%, 86.94% 71.02%, 83.52% 74.47%, 80.04% 77.8%, 76.5% 81%, 72.9% 84.08%, 69.23% 87.04%, 65.51% 89.88%, 61.72% 92.59%, 57.88% 95.18%, 53.97% 97.65%, 50% 100%, 46.03% 97.65%, 42.12% 95.18%, 38.28% 92.59%, 34.49% 89.88%, 30.77% 87.04%, 27.1% 84.08%, 23.5% 81%, 19.96% 77.8%, 16.48% 74.47%, 13.06% 71.02%, 9.7% 67.45%, 6.41% 63.76%, 3.17% 59.94%, 0% 56%);
  transform-origin: top center;
  backface-visibility: hidden;
  filter: drop-shadow(0 6px 10px rgb(0 0 0 / 0.35));
}
.style-envelope .seal { position: relative; z-index: 2; }
.opening.style-envelope .seal { animation: seal-lift 0.5s ease-in forwards; }
.opening.style-envelope .flap { animation: flap-open 0.9s cubic-bezier(0.5, 0, 0.3, 1) 0.3s forwards; }
.opening.style-envelope .leaf-whole { animation: envelope-away 1.1s cubic-bezier(0.6, 0, 0.3, 1) 1.05s forwards; }
.opening.style-envelope { animation: cover-out 0.4s ease 1.9s forwards; }
@keyframes seal-lift { to { transform: scale(1.15); opacity: 0; } }
@keyframes flap-open { to { transform: rotateX(178deg); opacity: 0.4; } }
@keyframes envelope-away { to { transform: translateY(105%); } }

/* Fade: a glow, then the cover dissolves into light. */
.opening.style-fade .seal { animation: seal-flare 0.6s ease-out forwards; }
.opening.style-fade { animation: cover-dissolve 1s ease 0.45s forwards; }
@keyframes cover-dissolve { to { opacity: 0; transform: scale(1.08); filter: blur(6px) brightness(1.4); } }

.opening.style-reduced { animation: cover-out 0.4s ease forwards; }

/* Closing: each opening animation backwards, its start mirrored, so the cover comes back the way it left. */
.closing { cursor: default; }
/* Backing out through the doors as they close (curve mirrored, as it runs reversed: fast, then easing). */
.closing.style-gatefold {
  animation:
    cover-out 0.25s ease-out 0.05s reverse both,
    cover-zoom 1.4s cubic-bezier(0.65, 0, 0.8, 0.4) 0.05s reverse both;
}
/* Closing: the same two movements, with their own curves (curves given mirrored, as a reversed animation runs its curve backwards): the
   doors glide in from the sides, already turning, and swing shut with their weight, slowing as they meet. */
.closing.style-gatefold .leaf-left {
  animation:
    door-slide-left 0.8s cubic-bezier(0.6, 0, 0.8, 0.6) 0.05s reverse both,
    door-turn-left 1.65s cubic-bezier(0.7, 0, 0.45, 1) 0.05s reverse both;
}
.closing.style-gatefold .leaf-right {
  animation:
    door-slide-right 0.8s cubic-bezier(0.6, 0, 0.8, 0.6) 0.05s reverse both,
    door-turn-right 1.65s cubic-bezier(0.7, 0, 0.45, 1) 0.05s reverse both;
}
.closing.style-gatefold .door-shade { animation: door-shade 1.65s cubic-bezier(0.7, 0, 0.45, 1) 0.05s reverse both; }
.closing.style-gatefold .seal-layer .seal { animation: seal-sink 0.6s ease-out 1.7s reverse both; }
.closing.style-envelope { animation: cover-out 0.4s ease 0s reverse both; }
.closing.style-envelope .leaf-whole { animation: envelope-away 1.1s cubic-bezier(0.7, 0, 0.4, 1) 0.15s reverse both; }
.closing.style-envelope .flap { animation: flap-open 0.9s cubic-bezier(0.7, 0, 0.5, 1) 1.1s reverse both; }
.closing.style-envelope .seal { animation: seal-lift 0.5s ease-out 1.8s reverse both; }
.closing.style-fade { animation: cover-dissolve 1s ease 0.05s reverse both; }
.closing.style-fade .seal { animation: seal-flare 0.6s ease-in 0.9s reverse both; }
.closing.style-reduced { animation: cover-out 0.4s ease reverse both; }
@keyframes cover-out { to { opacity: 0; visibility: hidden; } }

@media (prefers-reduced-motion: reduce) {
  .seal, .hint { animation: none; }
}

/* The welcome screen (still): the cover's words in the page, over a library animation's end scene, the
   invitation's height (--invite-h, set by InvitationView); nothing of the cover itself. Its words come in
   with the invitation's text entrance once shown: one after another, or (welcome-together) all at once. */
.cover.still {
  position: relative;
  inset: auto;
  z-index: auto;
  height: var(--invite-h, 100vh);
  cursor: auto;
  perspective: none;
}
.still .face { background: none; }
.still .eyebrow, .still .names, .still .guest, .still .scroll-cue { text-shadow: 0 2px 14px rgb(0 0 0 / 0.45); }
.scroll-cue {
  position: absolute;
  left: 0;
  right: 0;
  bottom: max(18px, env(safe-area-inset-bottom));
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  font-size: 0.85rem;
  letter-spacing: 0.08em;
  color: color-mix(in srgb, var(--ink) 80%, transparent);
}
.scroll-cue svg { width: 22px; height: 22px; fill: none; stroke: var(--gold); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; animation: cue-bob 1.8s ease-in-out infinite; }
@keyframes cue-bob { 50% { transform: translateY(5px); } }
.still .eyebrow, .still .names, .still .guest, .still .scroll-cue, .still .seal { opacity: 0; }
.still.shown .eyebrow, .still.shown .names, .still.shown .guest, .still.shown .scroll-cue.ready {
  animation: welcome-in 0.9s cubic-bezier(0.2, 0.7, 0.2, 1) var(--welcome-delay, 0ms) both;
}
.still.shown .seal { animation: welcome-fade 0.9s ease var(--welcome-delay, 0ms) both, seal-breathe 3.2s ease-in-out 1s infinite; }
.still.shown .eyebrow { --welcome-delay: 150ms; }
.still.shown .seal { --welcome-delay: 300ms; }
.still.shown .names { --welcome-delay: 450ms; }
.still.shown .guest { --welcome-delay: 650ms; }
.still.welcome-together.shown > * { --welcome-delay: 0ms; }
.still.welcome-together.shown .eyebrow, .still.welcome-together.shown .seal, .still.welcome-together.shown .names, .still.welcome-together.shown .guest { --welcome-delay: 150ms; }
.still { --welcome-from: translateY(18px); }
.still.welcome-fade { --welcome-from: none; }
.still.welcome-scale { --welcome-from: scale(0.94); }
@keyframes welcome-in { from { opacity: 0; transform: var(--welcome-from); } to { opacity: 1; transform: none; } }
@keyframes welcome-fade { from { opacity: 0; } to { opacity: 1; } }
/* Leaving (back into the animation): the entrance played backwards, last in first out (WELCOME_OUT_MS). */
.still.shown.leaving .eyebrow, .still.shown.leaving .names, .still.shown.leaving .guest,
.still.shown.leaving .seal, .still.shown.leaving .scroll-cue {
  animation: welcome-out 0.5s cubic-bezier(0.5, 0, 0.75, 0.4) var(--leave-delay, 0ms) both;
}
.still.shown.leaving .scroll-cue, .still.shown.leaving .guest { --leave-delay: 0ms; }
.still.shown.leaving .names { --leave-delay: 100ms; }
.still.shown.leaving .seal { --leave-delay: 200ms; }
.still.shown.leaving .eyebrow { --leave-delay: 300ms; }
.still.welcome-together.shown.leaving > *, .still.welcome-together.shown.leaving .eyebrow, .still.welcome-together.shown.leaving .seal,
.still.welcome-together.shown.leaving .names, .still.welcome-together.shown.leaving .guest { --leave-delay: 0ms; }
@keyframes welcome-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: var(--welcome-from); } }
@media (prefers-reduced-motion: reduce) {
  .still .eyebrow, .still .names, .still .guest, .still .seal, .still .scroll-cue.ready { opacity: 1; animation: none !important; }
}
</style>

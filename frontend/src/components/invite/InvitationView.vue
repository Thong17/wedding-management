<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { InviteAudio, saveSoundPreference, soundPreference, type SoundSettings } from '@/invite/audio'
import { particleColor, particleCount, particleKinds, particleScale, viewIn, type BankQrFiles, type OpenBankQr, type InviteConfig, type InviteImages, type InviteLanguage, type InviteOpenings, type InviteOrnaments } from '@/invite/config'
import { CUSTOM_DIVIDER, customOrnamentLook, isCustomDesign } from '@/invite/customOrnaments'
import { FONT_PAIRINGS, loadFonts } from '@/invite/fonts'
import { lastFrame } from '@/invite/frames'
import { inviteLabels } from '@/invite/labels'
import { INVITE_SCROLLER } from '@/invite/road'
import '@/invite/ornate.css'
import '@/invite/apple-khmer.css'
import InviteCard from './InviteCard.vue'
import InviteCover from './InviteCover.vue'
import InviteSequence from './InviteSequence.vue'
import InviteParticles from './InviteParticles.vue'
import InviteQrDialog from './InviteQrDialog.vue'
import InviteLightbox from './InviteLightbox.vue'
import InviteService from './InviteService.vue'

/**
 * The whole guest experience for one design: the cover, the opening animation, then the invitation.
 * The same component runs the public page, the editor's live preview and the Preview window, so what
 * the organizer sees is exactly what guests get. It fills its parent and lays out by the parent's
 * width (container queries), not the window's, so phone and desktop previews are real layouts.
 */
const props = withDefaults(
  defineProps<{
    config: InviteConfig
    images: InviteImages
    /** Protected bank QR codes, id → their checked link and account name. */
    bankQrFiles?: BankQrFiles | null
    /** The Custom frame design's SVG drawings, id → markup. */
    ornaments?: InviteOrnaments | null
    /** The event, for its date and venue where the design leaves them blank (public data has them). */
    event?: { date: string; venue: string } | null
    /** Start with the invitation open (the editor's side preview). */
    startOpen?: boolean
    /** Show it in this language (the editor shows the language being written); else the design's own. */
    language?: InviteLanguage | null
    /** The guest's name for the cover, from the link (?guest_name_en=...&guest_name_kh=...). */
    guestName?: { en?: string; km?: string } | null
    /** Library opening animations by id: the one animation.sequence names plays for style "sequence". */
    openings?: InviteOpenings | null
  }>(),
  { bankQrFiles: null, ornaments: null, event: null, startOpen: false, language: null, guestName: null, openings: null },
)
// A library opening animation (style "sequence"): its frames instead of the drawn cover, and its end scene
// behind the invitation. Not known (yet): the drawn cover, opening as "fade".
const sequence = computed(() => {
  const animation = props.config.animation
  return animation.style === 'sequence' && animation.sequence != null ? props.openings?.[String(animation.sequence)] ?? null : null
})
// The end scene keeps the animation's last frame behind the invitation.
const sceneBg = computed(() => (sequence.value ? lastFrame(sequence.value) : null))
const coverStyle = computed(() => (props.config.animation.style === 'sequence' ? 'fade' : props.config.animation.style))
// The Custom frame design: the organizer's own corner, top ornament and divider (classes and CSS variables).
const customLook = computed(() => customOrnamentLook(props.config.design, props.ornaments ?? undefined))
// The Custom design is drawn in gold (Colorful tones have their own coloured pictures): it shows as Plain.
const tone = computed(() =>
  isCustomDesign(props.config.design) && props.config.design.ornate_tone === 'colorful' ? 'plain' : props.config.design.ornate_tone,
)
provide(CUSTOM_DIVIDER, computed(() => customLook.value.classes.includes('frames-custom-divider')))
const emit = defineEmits<{ opened: []; closed: [] }>()

type Phase = 'cover' | 'opening' | 'open' | 'closing'
const phase = ref<Phase>(props.startOpen || !props.config.animation.enabled ? 'open' : 'cover')
// The invitation rises into view only when it is revealed by the opening, not when shown directly.
const revealing = ref(false)

// In English, a Khmer pairing switches to its Latin fonts (see FontPairing.latin).
const pairing = computed(() => {
  const fonts = FONT_PAIRINGS[props.config.design.font] ?? FONT_PAIRINGS.classic
  return language.value === 'en' && fonts.latin ? { ...fonts, ...fonts.latin } : fonts
})
// Guests can switch between Khmer and English; it opens in the design's language.
const language = ref<InviteLanguage>(props.language ?? props.config.content.language)
watch(
  () => props.language ?? props.config.content.language,
  (lang) => (language.value = lang),
)
function switchLanguage() {
  language.value = language.value === 'km' ? 'en' : 'km'
}
const labels = computed(() => inviteLabels(language.value, props.config.template))
const content = computed(() => viewIn(props.config, language.value, props.event))

// Sound: the chime as it opens and closes, and the background music. Created on the first tap (browsers
// allow sound only after one); the guest's on / off choice is kept on their phone.
const soundOn = ref(soundPreference())
const soundSettings = computed<SoundSettings>(() => {
  const audio = props.config.audio
  return {
    music: audio.music,
    songUrl: audio.music_file != null ? props.images[String(audio.music_file)] ?? null : null,
    volume: audio.volume,
    openSound: audio.open_sound,
  }
})
const hasSound = computed(() => props.config.audio.music !== 'none' || props.config.audio.open_sound)
let sound: InviteAudio | null = null
function soundEngine(): InviteAudio {
  sound ??= new InviteAudio(soundSettings.value, !soundOn.value)
  sound.unlock()
  return sound
}
watch(soundSettings, (settings) => sound?.update(settings), { deep: true })
function toggleSound() {
  soundOn.value = !soundOn.value
  saveSoundPreference(soundOn.value)
  const engine = soundEngine()
  engine.setMuted(!soundOn.value)
  if (soundOn.value && phase.value === 'open') engine.startMusic()
}
onBeforeUnmount(() => sound?.dispose())

const fontsReady = ref(false)
watch(
  () => props.config.design.font,
  async (font) => {
    fontsReady.value = false
    await loadFonts(font)
    fontsReady.value = true
  },
  { immediate: true },
)

// Turning the opening off (in the editor) shows the invitation straight away.
watch(
  () => props.config.animation.enabled,
  (on) => {
    if (!on) phase.value = 'open'
  },
)

/** The card zooms about a point a little above the middle of what is on screen (it is much taller). */
const zoomOrigin = ref('50% 40vh')
function aimZoom() {
  const el = scroll.value
  if (el) zoomOrigin.value = '50% ' + Math.round(el.scrollTop + el.clientHeight * 0.45) + 'px'
}
function open() {
  if (phase.value !== 'cover') return
  aimZoom()
  phase.value = 'opening'
  // A library animation plays its frames first; then the page fades in on its welcome screen (no rise).
  if (!sequence.value) revealing.value = true
  if (hasSound.value) {
    const engine = soundEngine() // within the tap
    engine.playTransition(false, coverStyle.value)
    engine.startMusic()
  }
}
function done() {
  // A library animation: the page starts at its top, on the welcome screen.
  if (sequence.value) scroll.value?.scrollTo?.({ top: 0 })
  phase.value = 'open'
  emit('opened')
}
/**
 * Scrolling up from the top of the welcome screen takes the guest back into the library animation: a
 * scroll animation shows its last frame and scrolls backwards with them; a tap one plays backwards (as close).
 */
// First the welcome screen's words leave, their entrance reversed (InviteCover .leaving: 0.5 s, the last of
// them starting 300 ms in, or all at once), then the frames come back.
const leaving = ref(false)
let leaveTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(leaveTimer))
function back() {
  if (!paged.value || holding.value || leaving.value) return
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const outMs = reduced ? 0 : props.config.design.reveal_sequence === false ? 500 : 800
  leaving.value = true
  leaveTimer = setTimeout(() => {
    leaving.value = false
    if (!paged.value) return
    if (sequence.value?.playback !== 'scroll') return close()
    frames.value?.showEnd()
    sound?.playTransition(true, coverStyle.value)
    closed()
  }, outMs)
}
// A library animation's frames dissolving into the end scene: the welcome screen comes in under them at
// once (its words' entrance with it), a cross-fade rather than one after the other.
const handover = ref(false)
watch(phase, (now) => {
  if (now !== 'opening') handover.value = false
})
function framesFading() {
  if (phase.value !== 'opening') return
  scroll.value?.scrollTo?.({ top: 0 })
  handover.value = true
}
/** Changed mind while the words were leaving (scrolling down again): they come back, the frames stay away. */
function stayOnWelcome() {
  clearTimeout(leaveTimer)
  leaving.value = false
}
/** The close button: the opening plays backwards and the cover comes back. */
function close() {
  if (phase.value !== 'open') return
  aimZoom()
  phase.value = 'closing'
  sound?.playTransition(true, coverStyle.value)
}
const scroll = ref<HTMLElement | null>(null)
// The programme road animates with this scrolling (InviteRoad).
provide(INVITE_SCROLLER, scroll)
// The invitation's own height (--invite-h): the welcome screen of a library animation fills it.
const root = ref<HTMLElement | null>(null)
const height = ref<number | null>(null)
let resizes: ResizeObserver | null = null
onMounted(() => {
  const measure = () => root.value && (height.value = root.value.clientHeight)
  measure()
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    resizes = new ResizeObserver(measure)
    resizes.observe(root.value)
  }
})
onBeforeUnmount(() => resizes?.disconnect())

// After a library animation: the welcome screen, then the invitation below it (the page's own scrolling).
const welcome = ref<{ $el: HTMLElement } | null>(null)
const card = ref<{ revealAbove: (y: number) => void } | null>(null)
// The welcome screen stays put for WELCOME_HOLD_MS after the frames end: the page doesn't scroll meanwhile
// (.holding), so a scroll carrying on past the frames can't skip it; then the "scroll for more" cue shows
// and the page scrolls.
const WELCOME_HOLD_MS = 1000
const welcomeReady = ref(false)
let welcomeTimer: ReturnType<typeof setTimeout> | undefined
watch(
  [phase, sequence],
  ([now, seq]) => {
    clearTimeout(welcomeTimer)
    welcomeReady.value = false
    if (now !== 'open' || !seq) return
    welcomeTimer = setTimeout(() => (welcomeReady.value = true), WELCOME_HOLD_MS)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(welcomeTimer))
const paged = computed(() => !!sequence.value && phase.value === 'open')
const holding = computed(() => paged.value && !welcomeReady.value)

// Leaving the welcome screen: what will be on screen once it has scrolled away starts coming in now, with
// the scroll, rather than in waves after it.
function onPageScroll() {
  const el = scroll.value
  const screen = welcome.value?.$el
  if (!paged.value || !el || !screen) return
  const bottom = screen.getBoundingClientRect().bottom
  const box = el.getBoundingClientRect()
  if (bottom > box.top + 1) card.value?.revealAbove(box.bottom + (bottom - box.top))
}

const frames = ref<{ showEnd: () => void; scrollBy: (dy: number) => void } | null>(null)
const atTop = () => (scroll.value?.scrollTop ?? 0) <= 0
// Back in a scroll animation, a wheel or touch still aimed at the page (now hidden) scrolls the frames.
const scrubbing = () => phase.value === 'cover' && sequence.value?.playback === 'scroll'

// A mouse wheel turned on and on stays aimed where it started until the mouse moves: from the frames (hidden
// once open) it's passed on to the invitation, and from the page (hidden once back in the frames) to them.
function onWheel(event: WheelEvent) {
  const el = scroll.value
  if (!el || event.ctrlKey) return
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1
  const onFrames = !!(event.target as Element | null)?.closest?.('.sequence')
  if (scrubbing() && !onFrames) {
    event.preventDefault()
    frames.value?.scrollBy(event.deltaY * unit)
    return
  }
  if (!paged.value) return
  if (leaving.value) {
    event.preventDefault()
    if (event.deltaY > 0) stayOnWelcome()
    return
  }
  // Up from the top of the welcome screen: back into the animation.
  if (event.deltaY < 0 && atTop()) {
    event.preventDefault()
    back()
    return
  }
  if (!onFrames) return
  event.preventDefault()
  if (holding.value) return
  el.scrollBy({ top: event.deltaY * unit })
}
// The same by touch: a finger drawn down from the top of the welcome screen.
let touchY: number | null = null
function onTouchStart(event: TouchEvent) {
  touchY = event.touches.length === 1 ? event.touches[0].clientY : null
}
function onTouchMove(event: TouchEvent) {
  if (touchY === null || event.touches.length !== 1) return
  const y = event.touches[0].clientY
  const onFrames = !!(event.target as Element | null)?.closest?.('.sequence')
  if (scrubbing() && !onFrames) {
    event.preventDefault()
    frames.value?.scrollBy(touchY - y)
    touchY = y
    return
  }
  if (leaving.value && touchY - y > 30) {
    stayOnWelcome()
    touchY = y
    return
  }
  if (paged.value && atTop() && y - touchY > 30) {
    if (event.cancelable) event.preventDefault()
    back()
    touchY = y
  }
}
onMounted(() => {
  root.value?.addEventListener('wheel', onWheel, { passive: false })
  root.value?.addEventListener('touchstart', onTouchStart, { passive: true })
  root.value?.addEventListener('touchmove', onTouchMove, { passive: false })
})
onBeforeUnmount(() => {
  root.value?.removeEventListener('wheel', onWheel)
  root.value?.removeEventListener('touchstart', onTouchStart)
  root.value?.removeEventListener('touchmove', onTouchMove)
})
function closed() {
  revealing.value = false
  phase.value = 'cover'
  scroll.value?.scrollTo?.({ top: 0 })
  emit('closed')
}
/** Back to the cover at once, to watch the opening again. */
// Each replay starts the frames afresh (they stay mounted once open).
const replays = ref(0)
function replay() {
  replays.value++
  revealing.value = false
  phase.value = props.config.animation.enabled ? 'cover' : 'open'
  scroll.value?.scrollTo?.({ top: 0 })
}
const coverMode = computed(() => (phase.value === 'opening' ? 'opening' : phase.value === 'closing' ? 'closing' : 'idle'))
// Once opened, the golden particles keep drifting behind the card (the cover has its own).
// They start once the doors are gone, so they don't compete with the opening for frames.
const backgroundParticles = computed(
  () =>
    props.config.animation.enabled &&
    props.config.animation.particles &&
    // With a library animation, from the start: over its frames, then behind the welcome screen and card.
    (phase.value === 'open' || phase.value === 'closing' || !!sequence.value),
)
// Over a library animation's frames while they play (and come back on close); behind the page once open.
// The same particles all along (same count and size), so they keep drifting as the frames give way.
const particlesOver = computed(() => !!sequence.value && phase.value !== 'open')
// A bank QR code tapped in the card, shown over the whole invitation.
const bankQr = ref<OpenBankQr | null>(null)
// A gallery photo tapped in the card, shown full size over everything.
const photos = ref<string[]>([])
const photoIndex = ref<number | null>(null)
function openPhoto(list: string[], index: number) {
  photos.value = list
  photoIndex.value = index
}
defineExpose({ replay, close, phase, language })
</script>

<template>
  <div
    ref="root"
    class="invitation"
    :class="[
      `card-${config.design.card_style}`,
      `frames-${config.design.ornate_style}`,
      `frames-${config.design.ornate_style}-${config.design.ornate_variant}`,
      `frames-tone-${tone}`,
      ...customLook.classes,
      { 'fonts-ready': fontsReady, 'on-scene': !!sequence },
    ]"
    :style="{
      '--paper': config.design.background,
      '--ink': config.design.text_color,
      '--gold': config.design.accent,
      '--names-scale': config.design.names_size / 100,
      '--cover-names-scale': config.design.cover_names_size / 100,
      '--invite-h': height ? `${height}px` : undefined,
      '--scene-card-blur': `${config.animation.card_blur ?? 6}px`,
      '--scene-card-color': config.animation.card_color || config.design.background,
      '--scene-card-opacity': `${config.animation.card_opacity ?? 12}%`,
      ...customLook.style,
    }"
    :lang="language"
  >
    <!-- A library animation's end scene: its last frame behind the invitation; its overlay (see-through in the
         middle) and its decorations at the left and right edges in front of it (the words scroll under them). -->
    <div v-if="sequence" class="scene" aria-hidden="true">
      <img v-if="sceneBg" class="scene-bg" :src="sceneBg" alt="" />
    </div>
    <div v-if="sequence && (sequence.background || sequence.left || sequence.right)" class="scene scene-front" aria-hidden="true">
      <img v-if="sequence.background" class="scene-bg" :src="sequence.background" alt="" />
      <img v-if="sequence.left" class="scene-decor left" :src="sequence.left" alt="" />
      <img v-if="sequence.right" class="scene-decor right" :src="sequence.right" alt="" />
    </div>
    <Transition name="particles">
      <div v-if="backgroundParticles" class="ambient" :class="{ over: particlesOver }" aria-hidden="true">
        <InviteParticles :color="particleColor(config, config.design.accent)" :count="particleCount(config, 60)" :scale="particleScale(config, 1.6)" :kinds="particleKinds(config)" />
      </div>
    </Transition>
    <div ref="scroll" class="scroll" :class="{ holding: holding || leaving }" :inert="phase === 'cover' || undefined" @scroll.passive="onPageScroll">
      <div
        class="stage"
        :class="{ revealing, leaving: phase === 'closing' && !sequence, hidden: phase === 'cover' || (!!sequence && phase !== 'open' && !handover) }"
        :style="{ transformOrigin: zoomOrigin }" @animationend.self="revealing = false">
        <!-- A library animation ends on a welcome screen (the cover's words), the invitation below it. -->
        <InviteCover
          v-if="sequence"
          ref="welcome"
          class="welcome"
          still
          :shown="phase === 'open' || handover"
          :cue="welcomeReady"
          :leaving="leaving"
          :config="config"
          :names="content"
          :guest-name="guestName"
          :images="images"
          :ornaments="ornaments"
          :labels="labels"
          :names-font="pairing.names"
          :fonts-ready="fontsReady"
          mode="idle"
        />
        <InviteCard
          ref="card"
          :config="config"
          :content="content"
          :images="images"
          :bank-qr-files="bankQrFiles ?? {}"
          :labels="labels"
          :names-font="pairing.names"
          :text-font="pairing.text"
          :active="phase !== 'cover'"
          :settled="phase === 'open'"
          @open-qr="bankQr = $event"
          @open-photo="openPhoto"
        />
        <InviteService :labels="labels" :style="{ fontFamily: pairing.text }" />
      </div>
    </div>
    <!-- Kept (hidden) once open: a mouse wheel turned on and on stays aimed at where it started (the frames),
         so its scrolling still arrives here and is passed on to the invitation (onWheel). -->
    <InviteSequence v-if="sequence" ref="frames" v-show="phase !== 'open'" :key="replays" :opening="sequence" :mode="coverMode" :labels="labels" @open="open" @fading="framesFading" @done="done" @closed="closed" />
    <InviteCover
      v-if="!sequence && phase !== 'open'"
      :config="config"
      :names="content"
      :guest-name="guestName"
      :images="images"
      :ornaments="ornaments"
      :labels="labels"
      :names-font="pairing.names"
      :fonts-ready="fontsReady"
      :mode="coverMode"
      @open="open"
      @done="done"
      @closed="closed"
    />
    <!-- Top right, over the cover and the card: language, sound, and (once open) close. -->
    <div class="controls">
      <button type="button" class="control lang" :aria-label="labels.switchLanguage" :title="labels.switchLanguage" @click="switchLanguage">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
        <span class="lang-name" :lang="language === 'km' ? 'en' : 'km'">{{ labels.otherLanguage }}</span>
      </button>
      <button
        v-if="hasSound"
        type="button"
        class="control"
        :aria-label="soundOn ? labels.soundOff : labels.soundOn"
        :aria-pressed="soundOn"
        :title="soundOn ? labels.soundOff : labels.soundOn"
        @click="toggleSound"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          <template v-if="soundOn"><path d="M16.5 8.5a5 5 0 0 1 0 7" /><path d="M19 6a8.5 8.5 0 0 1 0 12" /></template>
          <path v-else d="M17 9l5 6M22 9l-5 6" />
        </svg>
      </button>
      <Transition name="close-btn">
        <button v-if="phase === 'open' && config.animation.enabled" type="button" class="control close" :aria-label="labels.close" :title="labels.close" @click="close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </Transition>
    </div>
    <InviteLightbox :photos="photos" :index="photoIndex" :labels="labels" @close="photoIndex = null" @step="photoIndex = $event" />
    <InviteQrDialog :qr="bankQr" :ornate="config.design.ornate_frames.includes('gifts')" :labels="labels" :text-font="pairing.text" @close="bankQr = null" />
  </div>
</template>

<style scoped>
/* Corner radii for everything in the invitation. Where the browser draws squircle corners (see
   style.css), they are larger, as a squircle curve reads tighter than a circular one. */
.invitation {
  --r-lg: 18px;
  --r-md: 14px;
  --r-sm: 8px;
  container: invite / inline-size;
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  isolation: isolate;
  /* Behind the card: the paper color, deepened toward the ink, with a soft light in the middle. */
  background:
    radial-gradient(ellipse at 50% 30%, color-mix(in srgb, var(--paper) 70%, #fff) 0%, transparent 65%),
    color-mix(in srgb, var(--paper) 86%, var(--ink));
  color: var(--ink);
}
.card-minimal { background: var(--paper); }
.scroll {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none; /* scrolls by touch, wheel and keys, without a bar */
  padding: clamp(16px, 5cqi, 56px) clamp(12px, 4cqi, 48px) clamp(32px, 8cqi, 80px);
}
.stage { opacity: 0; transition: opacity 0.5s ease; }
.fonts-ready .stage { opacity: 1; }
/* Hidden by opacity, not visibility, so the card is already drawn when the doors start to open (making
   it visible then would draw the whole card in the first frames of the opening). */
.stage.hidden { opacity: 0; }
/* Revealed by the opening: the card rises out of the light as the cover parts. */
/* Opacity and transform only: a filter (blur) on the whole card would be redrawn every frame and make the
   doors above it stutter. */
/* Zooming in: the card comes up from the bottom, small, and grows to its size as it arrives (about the
   middle of the screen, zoomOrigin). Closing plays it backwards: the card sinks and shrinks as it fades,
   while the doors close over it. Tune: the rise (--rise-from), how large it starts (--rise-scale), timing. */
.stage {
  --rise-from: 120px;
  --rise-scale: 0.8;
}
.stage.revealing { animation: card-rise 1.5s cubic-bezier(0.25, 0.7, 0.25, 1) 0.75s both; }
/* Reversed, so the curve is given mirrored: in time it starts slowly and speeds away. */
.stage.leaving { animation: card-rise 1s cubic-bezier(0.2, 0.6, 0.5, 1) reverse both; }
@keyframes card-rise {
  from { opacity: 0; transform: translateY(var(--rise-from)) scale(var(--rise-scale)); }
  40% { opacity: 1; }
}
@supports (corner-shape: squircle) {
  .invitation { --r-lg: 32px; --r-md: 24px; --r-sm: 14px; }
}

/* A library animation's end scene: the last frame fills the frame behind the card (see-through on it). In
   front of the card (above .scroll) but under the animation's frames and the controls: the overlay fills the
   frame too, and each decoration keeps the frame's height at its edge, so on a wide screen they stay at the sides. */
.on-scene { background: #000; }
.scene { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.scene-front { z-index: 2; }
.scene-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.scene-decor { position: absolute; top: 0; height: 100%; width: auto; max-width: 60%; object-fit: cover; }
.scene-decor.left { left: 0; object-position: left center; }
.scene-decor.right { right: 0; object-position: right center; }
/* On the end scene the card is see-through, the scene blurred behind it and washed with a colour (the
   organizer's, animation.card_*), so the words stand out from the particles and the frame. */
.on-scene :deep(.invite-card) {
  background: color-mix(in srgb, var(--scene-card-color) var(--scene-card-opacity), transparent);
  box-shadow: none;
  -webkit-backdrop-filter: blur(var(--scene-card-blur));
  backdrop-filter: blur(var(--scene-card-blur));
}

/* The welcome screen fills the invitation's first screen, past the page's padding. */
.welcome {
  margin: calc(-1 * clamp(16px, 5cqi, 56px)) calc(-1 * clamp(12px, 4cqi, 48px)) clamp(16px, 5cqi, 56px);
}
/* The welcome screen holding: no scrolling yet. */
.scroll.holding { overflow-y: hidden; }

/* Golden particles behind the card once it is open. */
.ambient { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
/* Over a library animation's frames (z-index 5), under the controls. */
.ambient.over { z-index: 6; }
.scroll { z-index: 1; }
.scroll::-webkit-scrollbar { display: none; }
.particles-enter-active { transition: opacity 1.6s ease 0.8s; }
.particles-leave-active { transition: opacity 0.6s ease; }
.particles-enter-from, .particles-leave-to { opacity: 0; }

/* Controls: gold-rimmed buttons in the top corner, over the cover and the card. */
.controls {
  position: absolute;
  z-index: 7;
  top: max(12px, env(safe-area-inset-top));
  right: 12px;
  display: flex;
}
/* Spacing as a margin rather than gap, so the close button can grow its space smoothly (below). */
.control + .control { margin-left: 8px; }
.control {
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 999px;
  corner-shape: round;
  border: 1px solid color-mix(in srgb, var(--gold) 80%, transparent);
  background: color-mix(in srgb, var(--paper) 82%, transparent);
  backdrop-filter: blur(6px);
  color: var(--ink);
  box-shadow: 0 6px 18px rgb(0 0 0 / 0.18);
  cursor: pointer;
  transition: transform 0.2s ease, background 0.2s ease;
}
.control:hover { background: var(--paper); transform: translateY(-1px); }
.control:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.control svg { width: 20px; height: 20px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.lang-name { font-family: 'Apple Khmer', 'Suwannaphum', 'Noto Serif Khmer', 'Cormorant Garamond', Georgia, serif; font-size: 0.85rem; font-weight: 400; line-height: 1; }
.lang-name:lang(en) { font-weight: 600; letter-spacing: 0.04em; }
.lang-name:lang(km) { font-size: 1rem; line-height: 1.4; }
/* The close button opens up its space first, gliding the other buttons to the left, then fades in;
   leaving, it fades, then its space closes and they glide back. */
.close { width: 44px; min-width: 0; overflow: hidden; }
.close-btn-enter-active {
  transition:
    width 0.35s cubic-bezier(0.3, 0, 0.2, 1), margin 0.35s cubic-bezier(0.3, 0, 0.2, 1),
    padding 0.35s cubic-bezier(0.3, 0, 0.2, 1), border-width 0.35s cubic-bezier(0.3, 0, 0.2, 1),
    opacity 0.3s ease 0.15s, transform 0.3s ease 0.15s;
}
.close-btn-leave-active {
  transition:
    opacity 0.2s ease, transform 0.2s ease,
    width 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s, margin 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s,
    padding 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s, border-width 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s;
}
.control.close-btn-enter-from,
.control.close-btn-leave-to { width: 0; min-width: 0; padding-inline: 0; margin-left: 0; border-width: 0; opacity: 0; transform: scale(0.6); }

@media (prefers-reduced-motion: reduce) {
  .stage.revealing, .stage.leaving { animation: none; }
}
</style>

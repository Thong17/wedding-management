<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { InviteAudio, saveSoundPreference, soundPreference, type SoundSettings } from '@/invite/audio'
import { contentLanguageLock, coverLanguageLock, particleColor, particleCount, particleKinds, particleScale, viewIn, type BankQrFiles, type Feature, type OpenBankQr, type InviteConfig, type InviteImages, type InviteLanguage, type InviteOpenings, type InviteOrnaments, type CoverBox, type PreviewDevice } from '@/invite/config'
import { coverScreen, type CoverLayoutChange } from '@/invite/coverLayout'
import { CUSTOM_DIVIDER, customOrnamentLook, isCustomDesign } from '@/invite/customOrnaments'
import { FONT_PAIRINGS, loadFonts } from '@/invite/fonts'
import { lastFrame } from '@/invite/frames'
import { forScreen, pickScreen } from '@/invite/openingScreen'
import { inviteLabels } from '@/invite/labels'
import { INVITE_SCROLLER } from '@/invite/road'
import '@/invite/ornate.css'
import '@/invite/apple-khmer.css'
import InviteCard from './InviteCard.vue'
import InviteCover from './InviteCover.vue'
import InviteDecor from './InviteDecor.vue'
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
    /** Library animations by id: the one animation.intro names plays first. */
    openings?: InviteOpenings | null
    /** The published invitation's link name: its functions (RSVP, wishes, photos) send to it. None in a preview. */
    slug?: string | null
    /**
     * Open straight at one of the functions (a link or printed QR code, ?to=photos): no intro or cover, the
     * invitation open and scrolled to it.
     */
    jumpTo?: Feature | null
    /** The designer's preview: the cover's items can be moved, scaled and resized there (InviteCover's `edit`). */
    editCover?: { labels: Record<CoverBox | 'reset', string> } | null
  }>(),
  { bankQrFiles: null, ornaments: null, event: null, startOpen: false, language: null, guestName: null, openings: null, slug: null, jumpTo: null, editCover: null },
)
// The intro animation from the library: its frames play first (before the cover, or the invitation), and its
// end scene stays behind the invitation. Not known (yet): no intro.
const introStyle = computed(() => {
  const id = props.config.animation.intro
  return id != null ? props.openings?.[String(id)] ?? null : null
})
// The invitation's box (its own, not the window's: the editor shows it in a scaled device), measured as it
// shows and again as it changes (a phone turned, a window resized). Until then, the window's.
const box = ref({ width: typeof window === 'undefined' ? 0 : window.innerWidth, height: typeof window === 'undefined' ? 0 : window.innerHeight })
// The animation's version nearest the box's shape: the phone's, or its tablet or laptop one (openingScreen.ts).
const introScreen = computed(() => (introStyle.value ? pickScreen(introStyle.value, box.value.width, box.value.height) : 'phone'))
const intro = computed(() => (introStyle.value ? forScreen(introStyle.value, introScreen.value) : null))
// The cover's layout for the box's shape: its own per screen where set (coverLayout.ts).
const coverScreenShown = computed(() => coverScreen(box.value.width, box.value.height))
// The drawn cover that opens (animation.enabled), after the intro if there is one.
const hasCover = computed(() => props.config.animation.enabled)
// With both, the cover can come first, then the intro (animation.cover_first); else (as before) the intro first.
// coverAfter: a cover after the intro, or one on its own: the cover as it has always played.
const coverFirst = computed(() => hasCover.value && !!intro.value && props.config.animation.cover_first)
const coverAfter = computed(() => hasCover.value && !coverFirst.value)
// Opening style "None" (animation.cover_blend, with an intro): the cover's words on the intro's frame, without a
// cover of their own (the first frame with the cover first, the end scene's last frame after the intro).
const blend = computed(() => hasCover.value && !!intro.value && props.config.animation.cover_blend)
// The sound of the cover opening and closing: its style's (style "None": the fade's, as it plays; its saved style
// is only for older versions).
const transitionStyle = computed(() => (blend.value ? 'fade' : props.config.animation.style))
// The cover's decoration, kept in front of the invitation once the cover opens.
const coverDecor = computed(() => {
  const id = props.config.animation.cover_decor
  const shown = phase.value === 'opening' || phase.value === 'open' || phase.value === 'closing'
  // Only with the cover just before the invitation (with the intro between them, it would hide its frames).
  return coverAfter.value && shown && id != null ? props.images[String(id)] ?? null : null
})
// The end scene keeps the animation's last frame behind the invitation.
const sceneBg = computed(() => (intro.value ? lastFrame(intro.value) : null))
// The overlay in front of the words (see-through), unless this screen's version puts it behind them.
const overlayInFront = computed(() => intro.value?.background_front !== false)
// The Custom frame design: the organizer's own corner, top ornament and divider (classes and CSS variables).
const customLook = computed(() => customOrnamentLook(props.config.design, props.ornaments ?? undefined))
// The Custom design is drawn in gold (Colorful tones have their own coloured pictures): it shows as Plain.
const tone = computed(() =>
  isCustomDesign(props.config.design) && props.config.design.ornate_tone === 'colorful' ? 'plain' : props.config.design.ornate_tone,
)
provide(CUSTOM_DIVIDER, computed(() => customLook.value.classes.includes('frames-custom-divider')))
const emit = defineEmits<{
  opened: []
  closed: []
  coverLayout: [change: CoverLayoutChange]
  coverReset: [where: { screen: PreviewDevice; lang: InviteLanguage; box: CoverBox }]
}>()

/**
 * intro: the intro's frames (scrolled through, or waiting for a tap); intro-out: they play on and dissolve;
 * intro-back: they come back and play backwards. cover → opening → open → closing → cover: the drawn cover.
 * With the cover first (coverFirst): cover → opening (onto the intro, under it) → intro → intro-out → open, and
 * back: intro-back → closing (the cover over the intro's first frame) → cover.
 */
type Phase = 'intro' | 'intro-out' | 'intro-back' | 'cover' | 'opening' | 'open' | 'closing'
const firstPhase = (): Phase => (intro.value && !coverFirst.value ? 'intro' : hasCover.value ? 'cover' : 'open')
const jumping = computed(() => !!props.jumpTo && props.config.features[props.jumpTo]?.enabled)
const phase = ref<Phase>(props.startOpen || jumping.value ? 'open' : firstPhase())
// Style "None", the cover first, a scroll intro: its words fading off the frames as the scroll plays them.
const wordsFading = ref(false)
const introShown = computed(
  () =>
    phase.value === 'intro' ||
    phase.value === 'intro-out' ||
    phase.value === 'intro-back' ||
    // The cover first: the intro is under it, on its first frame, all the while (with style "None", under its words).
    // Kept there, not taken away: a scroll that brought the guest back up to the cover (a touchpad's momentum, a
    // finger still drawing down) stays with the frames, at their top, rather than going to the page around them.
    (coverFirst.value && (phase.value === 'cover' || phase.value === 'opening' || phase.value === 'closing')),
)
const coverShown = computed(() => phase.value === 'cover' || phase.value === 'opening' || phase.value === 'closing' || wordsFading.value)
// The cover opening or closing over the invitation (as it always has): not with the cover first, where it opens
// onto the intro.
const coverOverInvitation = computed(() => !coverFirst.value && (phase.value === 'opening' || phase.value === 'closing'))
// The invitation rises into view only when it is revealed by the opening, not when shown directly.
const revealing = ref(false)

// In English, a Khmer pairing switches to its Latin fonts (see FontPairing.latin).
function pairingIn(lang: InviteLanguage) {
  const fonts = FONT_PAIRINGS[props.config.design.font] ?? FONT_PAIRINGS.classic
  return lang === 'en' && fonts.latin ? { ...fonts, ...fonts.latin } : fonts
}
// Guests can switch between Khmer and English (`chosen`); it opens in the design's language (the designer: the one
// being written). The cover and the opened invitation can each be locked to one language (coverLanguageLock,
// contentLanguageLock), in the designer's preview too: that part then shows only it, without the button while it
// is in front. Both show while the cover opens, each in its own language.
const coverLock = computed(() => coverLanguageLock(props.config))
const contentLock = computed(() => contentLanguageLock(props.config))
const chosen = ref<InviteLanguage>(props.language ?? props.config.content.language)
watch(
  () => props.language ?? props.config.content.language,
  (lang) => (chosen.value = lang),
)
const coverLanguage = computed(() => coverLock.value || chosen.value)
const contentLanguage = computed(() => contentLock.value || chosen.value)
// The part in front: the intro and the cover until it opens (with no cover, the invitation from the start).
// With the cover first, everything before the invitation (the cover, its opening, the intro) is its part.
const coverInFront = computed(() => hasCover.value && phase.value !== 'open' && !(phase.value === 'opening' && !coverFirst.value))
const language = computed(() => (coverInFront.value ? coverLanguage.value : contentLanguage.value))
const locked = computed(() => !!(coverInFront.value ? coverLock.value : contentLock.value))
// The language button's width follows its word: measured as it comes and goes, so its space opens and closes
// over the whole move (as the close button's fixed width does), then let go so a new word fits.
function langWidth(el: Element) {
  const button = el as HTMLElement
  // Coming in it is squeezed and shrunk (lang-btn-enter-from): measured for a moment at its full size, with no transition
  // (else its padding and border would start sliding back from that moment: a flicker), then settled squeezed
  // before the transition comes back. Its layout width (the designer's preview is scaled), a pixel over its rounding,
  // so letting go at the end (langFree) moves nothing.
  const squeezed = ['maxWidth', 'paddingInline', 'borderWidth', 'transform'] as const
  button.style.transition = 'none'
  squeezed.forEach((key, i) => (button.style[key] = ['none', '11px', '1px', 'none'][i]))
  button.style.setProperty('--lang-width', `${button.offsetWidth + 1}px`)
  squeezed.forEach((key) => (button.style[key] = ''))
  void button.offsetWidth
  button.style.transition = ''
}
function langFree(el: Element) {
  ;(el as HTMLElement).style.removeProperty('--lang-width')
}
function switchLanguage() {
  chosen.value = language.value === 'km' ? 'en' : 'km'
}
// The controls in the language in front; the cover and the invitation each in its own.
const labels = computed(() => inviteLabels(language.value, props.config.template))
const coverLabels = computed(() => inviteLabels(coverLanguage.value, props.config.template))
const coverView = computed(() => viewIn(props.config, coverLanguage.value, props.event))
const coverPairing = computed(() => pairingIn(coverLanguage.value))
const contentLabels = computed(() => inviteLabels(contentLanguage.value, props.config.template))
const content = computed(() => viewIn(props.config, contentLanguage.value, props.event))
const contentPairing = computed(() => pairingIn(contentLanguage.value))
// The guest's name from the link, in the invitation's language (else the other), for the functions' forms.
const guestNameShown = computed(() => {
  const given = props.guestName
  return (contentLanguage.value === 'km' ? given?.km || given?.en : given?.en || given?.km) ?? ''
})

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
// Whether the browser lets it play: on an iPhone not until a tap (a scroll or a swipe allows no sound), so until then
// the button shows the sound off, and comes on with the tap. (Always, where there is no audio engine to ask.)
const audioSupported = typeof window !== 'undefined' && !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
const soundPlayable = ref(!audioSupported)
const soundShownOn = computed(() => soundOn.value && soundPlayable.value)
let sound: InviteAudio | null = null
function soundEngine(onlyAsk = false): InviteAudio {
  sound ??= new InviteAudio(soundSettings.value, !soundOn.value, (playable) => (soundPlayable.value = playable))
  sound.unlock(onlyAsk)
  return sound
}
watch(soundSettings, (settings) => sound?.update(settings), { deep: true })
function toggleSound() {
  if (soundOn.value && !soundPlayable.value) {
    // Shown off only because the browser held it back: this tap lets it play (it comes on), not off.
    const engine = soundEngine()
    if (phase.value === 'open') engine.startMusic()
    return
  }
  soundOn.value = !soundOn.value
  saveSoundPreference(soundOn.value)
  const engine = soundEngine()
  engine.setMuted(!soundOn.value)
  if (soundOn.value && phase.value === 'open') engine.startMusic()
}
onBeforeUnmount(() => sound?.dispose())
// Asked at once whether it may play: where the guest allows the site sound (Safari's Auto-Play setting for the
// website, Chrome's Sound) it does, and the button shows it on without a tap; elsewhere the first tap anywhere does.
onMounted(() => hasSound.value && soundEngine(true))
/**
 * The end of any touch, a click or a key, before the invitation is open: the sound gets ready there. The music
 * starts as the intro ends, and with a scroll intro that comes from a scroll, where browsers allow no sound to
 * start: ready from a touch before, it plays then. (Android allows it at the end of a swipe; an iPhone only at a
 * tap, so there the button shows the sound off until one.)
 */
function primeSound() {
  if (hasSound.value && phase.value !== 'open') soundEngine()
}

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

// Turning the cover or the intro off (in the editor) moves on to what is left.
watch([hasCover, intro], () => {
  if (!intro.value && introShown.value) phase.value = hasCover.value ? 'cover' : 'open'
  if (!hasCover.value && coverShown.value) phase.value = 'open'
})
watch(phase, (now, was) => {
  if (now === 'open') emit('opened')
  else if ((was === 'open' || was === 'closing' || was === 'intro-back') && (now === 'cover' || now === 'intro')) emit('closed')
})

/** The card zooms about a point a little above the middle of what is on screen (it is much taller). */
const zoomOrigin = ref('50% 40vh')
function aimZoom() {
  const el = scroll.value
  if (el) zoomOrigin.value = '50% ' + Math.round(el.scrollTop + el.clientHeight * 0.45) + 'px'
}
/** The cover tapped: it opens (its style's animation), the invitation rising out of it. */
function open() {
  if (phase.value !== 'cover') return
  // The cover first: it opens onto the intro, under it. (Style "None": its words fade off the intro's first
  // frame; a tap intro plays once they're gone, a scroll intro follows the scroll at once, the words fading over it.)
  if (coverFirst.value && blend.value && intro.value?.playback === 'scroll') {
    settle() // (the scroll that faded them doesn't bring them straight back)
    wordsFading.value = true
    phase.value = 'intro'
  } else if (coverFirst.value) phase.value = 'opening'
  else {
    aimZoom()
    phase.value = 'opening'
    revealing.value = true
    revealIn(REVEALED_MS.cover, 'opening')
  }
  if (hasSound.value) {
    const engine = soundEngine() // within the tap
    engine.playTransition(false, transitionStyle.value)
    engine.startMusic()
  }
}
function coverDone() {
  if (wordsFading.value) wordsFading.value = false
  if (phase.value !== 'opening') return
  if (!coverFirst.value) {
    phase.value = 'open'
    return
  }
  settle() // (a scroll still going doesn't take it straight back to the cover)
  phase.value = 'intro'
  if (blend.value && intro.value?.playback !== 'scroll') introStart() // the tap on the words plays it
}
/** The close button: the cover closes again over the invitation, or (no cover) the intro comes back. */
// The close button with the cover first: the intro plays back, then the cover closes over it (introClosed).
let closingAll = false
function close() {
  if (phase.value !== 'open') return
  if (coverAfter.value) {
    aimZoom()
    phase.value = 'closing'
    sound?.playTransition(true, transitionStyle.value)
  } else if (intro.value) {
    closingAll = coverFirst.value
    phase.value = 'intro-back'
    if (!coverFirst.value) sound?.playTransition(true, 'fade') // (with the cover first: as the cover closes)
  }
}
function coverClosed() {
  if (phase.value !== 'closing') return
  revealing.value = false
  phase.value = 'cover'
  scroll.value?.scrollTo?.({ top: 0 })
}

/** The intro's frames reached their end (scrolled through, or tapped): they play on and dissolve. */
function introStart() {
  if (phase.value !== 'intro') return
  phase.value = 'intro-out'
  if (hasSound.value) {
    const engine = soundEngine() // within the tap, for a tap-to-play intro
    if (!hasCover.value) engine.playTransition(false, 'fade')
    engine.startMusic()
  }
}
// As the frames dissolve, what follows comes in under them at once (a cross-fade): the cover is already
// there; with no cover, the invitation.
const handover = ref(false)
watch(phase, (now) => {
  if (now !== 'intro-out') handover.value = false
})
function introFading() {
  if (phase.value !== 'intro-out' || coverAfter.value) return
  scroll.value?.scrollTo?.({ top: 0 })
  handover.value = true
  revealIn(REVEALED_MS.intro, 'intro-out')
}
function introDone() {
  if (phase.value !== 'intro-out') return
  settle()
  // (No cover: the invitation was put at its top as the frames began to dissolve, and can't scroll since.)
  phase.value = coverAfter.value ? 'cover' : 'open'
}
function introClosed() {
  if (phase.value !== 'intro-back') return
  revealing.value = false
  // The cover first: it closes over the intro, back on its first frame (a scroll one at its top: closing leaves it
  // there). The same frames, kept: a fresh player would be blank until its first frame decodes. Style "None" also
  // when a tap intro was taken back by scrolling up from the invitation: its words come back on that first frame.
  if (closingAll || (coverFirst.value && blend.value)) {
    closingAll = false
    phase.value = 'closing'
    sound?.playTransition(true, transitionStyle.value)
    return
  }
  phase.value = 'intro'
  scroll.value?.scrollTo?.({ top: 0 })
}

// Just after the intro, for SETTLE_MS, a scroll turned back doesn't take the guest straight back into the intro.
// (The invitation itself scrolls at once: as soon as it shows, nothing holds it.)
const SETTLE_MS = 1000
const settling = ref(false)
let settleTimer: ReturnType<typeof setTimeout> | undefined
function settle() {
  clearTimeout(settleTimer)
  settling.value = true
  settleTimer = setTimeout(() => (settling.value = false), SETTLE_MS)
}
onBeforeUnmount(() => clearTimeout(settleTimer))
// The invitation is showing: open, the cover opening or closing over it, or (no cover) the intro's frames
// dissolving into it.
const shownInvitation = computed(() => phase.value === 'open' || coverOverInvitation.value || (phase.value === 'intro-out' && handover.value))
// It scrolls once it has fully appeared, without waiting for the rest (the frames' or the cover's last moments,
// the close button): open, or REVEALED_MS after it began to come in (its fade in from the intro, .stage; its
// rise out of the cover reaching full strength, card-rise).
const REVEALED_MS = { intro: 500, cover: 1350 } as const
const motionless = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const revealed = ref(false)
let revealTimer: ReturnType<typeof setTimeout> | undefined
function revealIn(ms: number, during: Phase) {
  clearTimeout(revealTimer)
  revealTimer = setTimeout(() => (revealed.value = phase.value === during || phase.value === 'open'), motionless ? 0 : ms)
}
watch(
  phase,
  (now) => {
    if (now === 'open') {
      clearTimeout(revealTimer)
      revealed.value = true
    } else if (now !== 'opening' && now !== 'intro-out') revealed.value = false
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(revealTimer))
const scrollable = computed(() => revealed.value && shownInvitation.value && phase.value !== 'closing')

/**
 * The end scene's decorations (and any layer that is an animation): in while the invitation shows, and not as
 * the cover closes over it; out otherwise, as they go (their exit, an animation rewinding) while the intro or
 * the cover comes back over them; then, once that is over and they are under it, ready: set back unseen to
 * where they come in from next time. Turning back mid-way, they come in again from where they got to.
 */
const DECOR_OUT_MS = 600
const decorIn = computed(() => shownInvitation.value && phase.value !== 'closing')
const decorGone = ref(true)
let decorTimer: ReturnType<typeof setTimeout> | undefined
watch(decorIn, (now) => {
  clearTimeout(decorTimer)
  decorGone.value = false
  if (!now) decorTimer = setTimeout(() => (decorGone.value = true), DECOR_OUT_MS)
})
onBeforeUnmount(() => clearTimeout(decorTimer))
const decorState = computed(() =>
  decorIn.value ? 'in' : decorGone.value && (phase.value === 'intro' || phase.value === 'cover') ? 'ready' : 'out',
)
const motion = (side: 'left' | 'right') => {
  const m = intro.value?.[`${side}_motion`]
  return [`enter-${m?.enter ?? 'fade'}`, `exit-${m?.exit ?? 'fade'}`]
}
// When it became scrollable (see onWheel).
let scrollableSince = Infinity
watch(scrollable, (now) => (scrollableSince = now ? performance.now() : Infinity))

/**
 * Scrolling up on the cover, or at the top of the invitation, takes the guest back into the intro: a scroll
 * intro shows (nearly) its last frame and scrolls backwards with them; a tap one plays backwards. With a cover,
 * scrolling up at the top of the invitation first closes the cover over it (as the close button does).
 */
// Within a pixel of it counts as the top: a scaled screen or preview can leave the page resting a fraction of a
// pixel down, which would otherwise count every turn up from there as a scroll begun below the top.
const atTop = () => (scroll.value?.scrollTop ?? 0) <= 1
// (With the cover first, nothing comes before the cover; from the invitation, back into the intro.)
const canGoBack = () => !!intro.value && !settling.value && ((phase.value === 'cover' && coverAfter.value) || (phase.value === 'open' && atTop()))
function back() {
  if (!canGoBack()) return
  if (phase.value === 'open' && coverAfter.value) {
    close()
    return
  }
  if (!hasCover.value) sound?.playTransition(true, 'fade')
  if (intro.value?.playback === 'scroll') {
    frames.value?.showEnd()
    revealing.value = false
    phase.value = 'intro'
  } else phase.value = 'intro-back'
}

const scroll = ref<HTMLElement | null>(null)
// The programme road animates with this scrolling (InviteRoad).
provide(INVITE_SCROLLER, scroll)
const root = ref<HTMLElement | null>(null)
const frames = ref<{ showEnd: () => void; scrollBy: (dy: number) => void; atBeginning: () => boolean } | null>(null)
// With the cover first: scrolling up (a finger drawn down) at the very start of the intro closes the cover over it
// again, as going back from the top of the invitation does. Only a scroll begun there: one that brought the intro
// back to its start stops there (a fresh turn of the wheel, or a finger put down there, goes back).
const introAtStart = () => phase.value === 'intro' && coverFirst.value && !settling.value && (frames.value?.atBeginning() ?? true)
let wheelFromIntroStart = false
let touchFromIntroStart = false
function backToCover() {
  if (!introAtStart()) return
  wordsFading.value = false
  phase.value = 'closing'
  sound?.playTransition(true, transitionStyle.value)
}
// Style "None" with the cover first: a scroll intro brought back to its first frame has the words fade in on it
// again, there and then (nothing to close over it: the guest scrolling back up is there).
function introAtFirstFrame() {
  if (phase.value !== 'intro' || !coverFirst.value || !blend.value) return
  wordsFading.value = false // (still fading: they come back)
  phase.value = 'closing'
  sound?.playTransition(true, 'fade')
}
// The cover first, opening or closing over the intro (letting a wheel or finger through as it goes): the intro's
// frames under it hold still till it's gone (its words, with style "None", gone before the intro begins). And on
// the cover itself, nothing before it: a scroll up still going (a touchpad's momentum, a finger still drawing
// down) stops there, rather than scrolling the page around it (the designer's, around its preview).
const holdingIntro = () =>
  coverFirst.value && (phase.value === 'cover' || phase.value === 'opening' || phase.value === 'closing')
// Back in a scroll intro, a wheel or touch still aimed at the page or cover (now under the frames) scrolls them.
const scrubbing = () => phase.value === 'intro' && intro.value?.playback === 'scroll'
// Style "None" with the cover first, and a scroll intro: scrolling on the cover's words fades them and plays the
// intro in the same move (the scroll passed on to its frames, under the words).
const wordsScroll = () => phase.value === 'cover' && coverFirst.value && blend.value && intro.value?.playback === 'scroll'

// A mouse wheel turned on and on stays aimed where it started until the mouse moves: from the frames (hidden
// once open) it's passed on to the invitation, and from the page or cover (under the frames again) to them.
// Only a scroll begun with the invitation at its top goes back into the intro: one that brought it up there stops
// at the top, however far it carries on (a flick's momentum, a wheel spun on, a finger still drawing down). A fresh
// turn of the wheel (after a pause of WHEEL_GAP_MS), or a finger put down at the top, goes back.
// A trackpad keeps sending turns after the fingers lift (its momentum, slowing all the while), so a new swipe made
// during it would never come "after a pause": at the top, turns picking up speed again (RISES in a row, well above
// the slowest since the top) are a new swipe, which goes back too. A mouse wheel spun on turns evenly, and stops.
const WHEEL_GAP_MS = 250
const RISES = 2
let lastWheel = -Infinity
let wheelScrolled = false // this run of turns began below the top (or scrolled the invitation)
let slowest = Infinity // the slowest turn of this run since it reached the top
let rising = 0 // turns in a row since then well above it
let wheelStarted = -Infinity // when the current run of turns began
function onWheel(event: WheelEvent) {
  const el = scroll.value
  if (!el || event.ctrlKey) return
  stopGlide()
  if (event.timeStamp - lastWheel > WHEEL_GAP_MS) {
    wheelScrolled = false
    wheelStarted = event.timeStamp
    wheelFromIntroStart = introAtStart()
  }
  lastWheel = event.timeStamp
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1
  if (phase.value === 'open' && !atTop()) {
    wheelScrolled = true
    slowest = Infinity
    rising = 0
  } else if (wheelScrolled && phase.value === 'open') {
    const speed = Math.abs(event.deltaY * unit)
    rising = speed > 2 * slowest + 8 ? rising + 1 : 0
    slowest = Math.min(slowest, speed)
    if (rising >= RISES && event.deltaY < 0) wheelScrolled = false // a new swipe, up: it goes back
  }
  if (wordsScroll() && event.deltaY > 0) {
    event.preventDefault()
    open()
    frames.value?.scrollBy(event.deltaY * unit)
    return
  }
  if (holdingIntro()) {
    event.preventDefault()
    return
  }
  if (event.deltaY < 0 && introAtStart()) {
    if (event.cancelable) event.preventDefault()
    if (wheelFromIntroStart) backToCover()
    return
  }
  if (event.deltaY > 0) wheelFromIntroStart = false
  const onFrames = !!(event.target as Element | null)?.closest?.('.sequence')
  if (scrubbing() && !onFrames) {
    event.preventDefault()
    frames.value?.scrollBy(event.deltaY * unit)
    return
  }
  if (event.deltaY < 0 && canGoBack()) {
    event.preventDefault()
    if (wheelScrolled && phase.value === 'open') return // it stops at the top
    back()
    return
  }
  // Once the invitation shows, it is scrolled here (not by the browser) by a turn still aimed at the frames or the
  // cover, and by any run of turns begun before it could scroll: the browser fixes where a run scrolls when it
  // begins, and would keep sending that one nowhere until the wheel paused. Held still until it can scroll.
  const onHidden = onFrames || !!(event.target as Element | null)?.closest?.('.cover')
  if (!shownInvitation.value || phase.value === 'closing') return
  if (!onHidden && scrollable.value && wheelStarted >= scrollableSince) return // a fresh run: the browser's own scroll
  event.preventDefault()
  if (scrollable.value) el.scrollBy({ top: event.deltaY * unit })
}
// The same by touch: a finger drawn down on the cover, or from the top of the invitation.
let touchY: number | null = null
let touchFromTop = false
let touchTop: number | null = null // where the finger was when the invitation reached its top
// A phone decides what a swipe scrolls when the finger comes down: one begun while the invitation couldn't scroll
// yet (or on the frames or the cover) would scroll nothing for its whole length, swipe after swipe while the guest
// keeps going. Those are moved here instead, gliding on when let go (as the phone's own scrolling does).
let touchStarted = -Infinity
let carried = false // this swipe is moved here
let lastMove = { y: 0, at: 0 }
let speed = 0 // px/ms, of the swipe moved here
let glide = 0
function stopGlide() {
  cancelAnimationFrame(glide)
  glide = 0
}
function onTouchStart(event: TouchEvent) {
  stopGlide()
  touchY = event.touches.length === 1 ? event.touches[0].clientY : null
  touchFromTop = atTop()
  touchTop = touchFromTop ? touchY : null
  touchFromIntroStart = introAtStart()
  touchStarted = performance.now()
  carried = false
  speed = 0
}
function onTouchEnd() {
  if (!carried || !scrollable.value || Math.abs(speed) < 0.05) return
  let last = performance.now()
  const step = (now: number) => {
    const dt = Math.min(48, now - last)
    last = now
    speed *= Math.pow(0.95, dt / 16) // slows as a flick on the page does
    scroll.value?.scrollBy({ top: speed * dt })
    glide = Math.abs(speed) > 0.02 && scrollable.value ? requestAnimationFrame(step) : 0
  }
  glide = requestAnimationFrame(step)
}
function onTouchMove(event: TouchEvent) {
  if (touchY === null || event.touches.length !== 1) return
  const y = event.touches[0].clientY
  if (touchFromIntroStart && y - touchY > 30 && introAtStart()) {
    if (event.cancelable) event.preventDefault()
    backToCover()
    touchY = y
    return
  }
  if (wordsScroll() && touchY - y > 4) {
    if (event.cancelable) event.preventDefault()
    open()
    frames.value?.scrollBy(touchY - y)
    touchY = y
    return
  }
  if (holdingIntro()) {
    if (event.cancelable) event.preventDefault()
    // (On the cover the finger is measured from where it came down: a slow swipe still adds up to open it.)
    if (phase.value !== 'cover') touchY = y
    return
  }
  const onFrames = !!(event.target as Element | null)?.closest?.('.sequence')
  if (scrubbing() && !onFrames) {
    event.preventDefault()
    frames.value?.scrollBy(touchY - y)
    touchY = y
    return
  }
  // Once the invitation shows: a finger on the frames or the cover (dissolving, opening, or hidden by now), or
  // put down before it could scroll, moves it here (held still until it can scroll). Not a finger drawn down
  // at its top, which may be going back into the intro (below).
  const onHidden = onFrames || !!(event.target as Element | null)?.closest?.('.cover')
  const pullingBack = phase.value === 'open' && y > touchY && atTop()
  if (shownInvitation.value && phase.value !== 'closing' && (onHidden || touchStarted < scrollableSince) && !pullingBack) {
    if (event.cancelable) event.preventDefault()
    if (scrollable.value) {
      const now = performance.now()
      const dy = touchY - y
      scroll.value?.scrollBy({ top: dy })
      if (carried && now > lastMove.at) speed = 0.6 * speed + 0.4 * ((lastMove.y - y) / (now - lastMove.at))
      lastMove = { y, at: now }
      carried = true
    }
    touchY = y
    return
  }
  // On the invitation: a finger put down at its top goes back after drawing 30px down; one put down below it
  // stops at the top.
  let from = touchY
  if (phase.value === 'open') {
    if (!atTop()) {
      touchTop = null
      return
    }
    if (!touchFromTop) return
    touchTop ??= y
    from = touchTop
  }
  if (y - from > 30 && canGoBack()) {
    if (event.cancelable) event.preventDefault()
    back()
    touchY = y
  }
}
// Opened straight at a function: the page shows it, and keeps it there while what is above it loads (pictures, the
// wishes) and the page grows, until the guest scrolls themselves.
const JUMP_SETTLE_MS = [0, 250, 700, 1500, 3000]
onMounted(() => {
  if (!jumping.value) return
  emit('opened')
  let moved = false
  const stop = () => (moved = true)
  for (const type of ['wheel', 'touchstart', 'keydown'] as const) root.value?.addEventListener(type, stop, { once: true, passive: true })
  const show = () => !moved && root.value?.querySelector(`#invite-${props.jumpTo}`)?.scrollIntoView({ block: 'start' })
  for (const ms of JUMP_SETTLE_MS) setTimeout(() => requestAnimationFrame(show), ms)
})
let boxes: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'undefined' || !root.value) return
  boxes = new ResizeObserver(([entry]) => {
    const { width, height } = entry!.contentRect
    if (width > 0 && height > 0 && (width !== box.value.width || height !== box.value.height)) box.value = { width, height }
  })
  boxes.observe(root.value)
})
onBeforeUnmount(() => boxes?.disconnect())
onMounted(() => {
  root.value?.addEventListener('wheel', onWheel, { passive: false })
  root.value?.addEventListener('touchstart', onTouchStart, { passive: true })
  root.value?.addEventListener('touchmove', onTouchMove, { passive: false })
  root.value?.addEventListener('touchend', onTouchEnd, { passive: true })
  for (const type of ['touchend', 'click', 'keydown'] as const) root.value?.addEventListener(type, primeSound, { passive: true })
})
onBeforeUnmount(() => {
  root.value?.removeEventListener('wheel', onWheel)
  root.value?.removeEventListener('touchstart', onTouchStart)
  root.value?.removeEventListener('touchmove', onTouchMove)
  root.value?.removeEventListener('touchend', onTouchEnd)
  for (const type of ['touchend', 'click', 'keydown'] as const) root.value?.removeEventListener(type, primeSound)
  stopGlide()
})
/** Back to the start at once (the intro, else the cover), to watch it again. */
// Each replay starts the frames afresh (they stay mounted once open).
const replays = ref(0)
function replay() {
  replays.value++
  wordsFading.value = false
  closingAll = false
  revealing.value = false
  handover.value = false
  phase.value = firstPhase()
  scroll.value?.scrollTo?.({ top: 0 })
}
// The cover on screen (else only hidden: see the template); the designer's boxes only while it is.
const coverVisible = computed(() => (coverFirst.value ? coverShown.value : phase.value !== 'open'))
const coverMode = computed(() => (phase.value === 'opening' || wordsFading.value ? 'opening' : phase.value === 'closing' ? 'closing' : 'idle'))
const introMode = computed(() => (phase.value === 'intro-out' ? 'opening' : phase.value === 'intro-back' ? 'closing' : 'idle'))
// The particles: one set from the start, so they never start again as one part gives way to the next. In
// front of the intro's frames and of the cover, behind the open invitation; drifting steadily all along (a
// burst as the cover opens would send them all racing off and a new wave in, which looks like a restart).
const backgroundParticles = computed(() => props.config.animation.particles && (!!intro.value || hasCover.value))
const particlesOver = computed(() => introShown.value || coverShown.value)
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
      { 'fonts-ready': fontsReady, 'on-scene': !!intro, 'cover-first': coverFirst, 'fit-stretch': intro?.fit === 'stretch' },
    ]"
    :style="{
      '--paper': config.design.background,
      '--ink': config.design.text_color,
      '--gold': config.design.accent,
      '--names-scale': config.design.names_size / 100,
      '--cover-names-scale': (coverLanguage === 'km' ? config.design.cover_names_size_km : config.design.cover_names_size_en) / 100,
      '--scene-card-blur': `${config.animation.card_blur ?? 6}px`,
      '--scene-card-color': config.animation.card_color || config.design.background,
      '--scene-card-opacity': `${config.animation.card_opacity ?? 12}%`,
      ...customLook.style,
    }"
    :lang="language"
  >
    <!-- The intro animation's end scene: its last frame behind the invitation; its overlay (see-through in the
         middle) and its decorations at the left and right edges in front of it (the words scroll under them).
         An overlay set to go behind the words (background_front: false) is drawn over the last frame instead. -->
    <div v-if="intro" class="scene" aria-hidden="true">
      <img v-if="sceneBg" class="scene-bg" :src="sceneBg" alt="" />
      <template v-if="intro.background && !overlayInFront">
        <InviteDecor v-if="intro.background_frames" :key="introScreen" class="scene-bg" :frames="intro.background_frames" :poster="intro.background" :playing="decorState === 'in'" />
        <img v-else class="scene-bg" :src="intro.background" alt="" />
      </template>
    </div>
    <div v-if="intro && ((intro.background && overlayInFront) || intro.left || intro.right)" class="scene scene-front" :class="`decor-${decorState}`" aria-hidden="true">
      <template v-if="intro.background && overlayInFront">
        <InviteDecor v-if="intro.background_frames" :key="introScreen" class="scene-bg" :frames="intro.background_frames" :poster="intro.background" :playing="decorState === 'in'" />
        <img v-else class="scene-bg" :src="intro.background" alt="" />
      </template>
      <template v-for="side in (['left', 'right'] as const)" :key="side">
        <template v-if="intro[side]">
          <InviteDecor v-if="intro[`${side}_frames`]" :key="introScreen" class="scene-decor" :class="[side, ...motion(side)]" :frames="intro[`${side}_frames`]!" :poster="intro[side]" :playing="decorState === 'in'" />
          <img v-else class="scene-decor" :class="[side, ...motion(side)]" :src="intro[side]!" alt="" />
        </template>
      </template>
    </div>
    <Transition name="particles">
      <div v-if="backgroundParticles" class="ambient" :class="{ over: particlesOver }" aria-hidden="true">
        <InviteParticles :color="particleColor(config, config.design.accent)" :count="particleCount(config, 60)" :scale="particleScale(config, 1.6)" :kinds="particleKinds(config)" />
      </div>
    </Transition>
    <!-- Under the intro and the cover the invitation is hidden (and inert); it shows as the cover opens, or
         (no cover) as the intro's frames dissolve. -->
    <!-- Not scrollable while hidden (a finger that drew the intro back and then on again would otherwise pan
         it under the frames, to be put back at its top as they dissolve: a jump); scrollable once it shows. -->
    <div ref="scroll" class="scroll" :class="{ still: !scrollable }" :style="{ '--space-top': config.design.space_top_px == null ? undefined : `${config.design.space_top_px}px`, '--space-bottom': config.design.space_bottom / 100 }" :inert="!shownInvitation || undefined">
      <div
        class="stage"
        :class="{ revealing, leaving: phase === 'closing' && !coverFirst, hidden: !(phase === 'open' || coverOverInvitation || handover) }"
        :lang="contentLanguage"
        :style="{ transformOrigin: zoomOrigin }" @animationend.self="revealing = false">
        <InviteCard
          :config="config"
          :content="content"
          :images="images"
          :bank-qr-files="bankQrFiles ?? {}"
          :labels="contentLabels"
          :names-font="contentPairing.names"
          :text-font="contentPairing.text"
          :active="phase === 'open' || coverOverInvitation || handover"
          :settled="phase === 'open'"
          :slug="slug"
          :guest-name="guestNameShown"
          @open-qr="bankQr = $event"
          @open-photo="openPhoto"
        />
        <InviteService :labels="contentLabels" :style="{ fontFamily: contentPairing.text }" />
      </div>
    </div>
    <!-- The drawn cover, under the intro's frames while they play (so it is simply there as they dissolve).
         Once open it is only hidden, not removed: a mouse wheel turned over it keeps aiming at it until the
         mouse moves, and a removed one would take those turns nowhere (see onWheel). -->
    <InviteCover
      v-if="hasCover"
      v-show="coverVisible"
      :config="config"
      :names="coverView"
      :guest-name="guestName"
      :images="images"
      :ornaments="ornaments"
      :labels="coverLabels"
      :names-font="coverPairing.names"
      :lang="coverLanguage"
      :fonts-ready="fontsReady"
      :mode="coverMode"
      :blend="blend"
      :screen="coverScreenShown"
      :edit="coverVisible ? editCover : null"
      :shown="coverFirst ? coverShown : phase !== 'intro' && phase !== 'intro-back'"
      @layout="emit('coverLayout', $event)"
      @reset="emit('coverReset', $event)"
      @open="open"
      @done="coverDone"
      @closed="coverClosed"
    />
    <!-- The cover's decoration stays in front of the open invitation (the words scroll under it): it takes over
         from the cover's own as it starts to open, in the same place, and hands back as it closes again. -->
    <img v-if="coverDecor" class="cover-decor-front" :src="coverDecor" alt="" aria-hidden="true" />
    <!-- The intro's frames, over everything but the controls. Kept (hidden) once past: a mouse wheel turned on
         and on stays aimed at where it started (the frames), so its scrolling still arrives here and is passed
         on (onWheel). -->
    <InviteSequence v-if="intro" ref="frames" :data-screen="introScreen" v-show="introShown" :key="replays" :opening="intro" :mode="introMode" :labels="labels" @open="introStart" @fading="introFading" @done="introDone" @closed="introClosed" @start="introAtFirstFrame" />
    <!-- Top right, over the cover and the card: language, sound, and (once open) close. -->
    <div class="controls">
      <!-- Hidden while the part in front is locked to one language: it comes and goes as the close button does. -->
      <Transition name="lang-btn" @enter="langWidth" @after-enter="langFree" @before-leave="langWidth">
        <button v-if="!locked" type="button" class="control lang" :aria-label="labels.switchLanguage" :title="labels.switchLanguage" @click="switchLanguage">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
          </svg>
          <span class="lang-name" :lang="language === 'km' ? 'en' : 'km'">{{ labels.otherLanguage }}</span>
        </button>
      </Transition>
      <button
        v-if="hasSound"
        type="button"
        class="control"
        :aria-label="soundShownOn ? labels.soundOff : labels.soundOn"
        :aria-pressed="soundShownOn"
        :title="soundShownOn ? labels.soundOff : labels.soundOn"
        @click="toggleSound"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9h4l5-4v14l-5-4H4z" />
          <template v-if="soundShownOn"><path d="M16.5 8.5a5 5 0 0 1 0 7" /><path d="M19 6a8.5 8.5 0 0 1 0 12" /></template>
          <path v-else d="M17 9l5 6M22 9l-5 6" />
        </svg>
      </button>
      <Transition name="close-btn">
        <button v-if="phase === 'open' && (hasCover || intro)" type="button" class="control close" :aria-label="labels.close" :title="labels.close" @click="close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </Transition>
    </div>
    <InviteLightbox :photos="photos" :index="photoIndex" :labels="contentLabels" @close="photoIndex = null" @step="photoIndex = $event" />
    <InviteQrDialog :qr="bankQr" :ornate="config.design.ornate_frames.includes('gifts')" :labels="contentLabels" :text-font="contentPairing.text" @close="bankQr = null" />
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
  /* No elastic bounce at its top and end (nor pull-to-refresh): while it bounced, a phone held on to the next
     swipe until it settled, and pulling down at the top goes back into the intro instead. */
  overscroll-behavior: none;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none; /* scrolls by touch, wheel and keys, without a bar */
  /* Above: as much as the organizer sets (design.space_top_px), else growing with the width; below: their share of
     the usual (space_bottom). */
  padding: var(--space-top, clamp(16px, 5cqi, 56px)) clamp(12px, 4cqi, 48px) calc(clamp(32px, 8cqi, 80px) * var(--space-bottom, 1));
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

/* The intro animation's end scene: the last frame fills the frame behind the card (see-through on it). In
   front of the card (above .scroll) but under the animation's frames and the controls: the overlay fills the
   frame too, and each decoration keeps the frame's height at its edge, so on a wide screen they stay at the sides. */
.on-scene { background: #000; }
.scene { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.scene-front { z-index: 2; }
.scene-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
/* The animation stretched to the screen (fit "stretch"): its end scene's background and overlay too, picture or
   frames (an animated layer's canvas is drawn at its frames' size, fitted here). The side decorations keep their shape. */
.fit-stretch .scene-bg { object-fit: fill; }
/* The cover's decoration over the open invitation: like the cover (z-index 5), after it, so above it as it
   opens; under the intro's frames, the particles in front and the controls. */
.cover-decor-front { position: absolute; inset: 0; z-index: 5; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.scene-decor { position: absolute; top: 0; height: 100%; width: auto; max-width: 60%; object-fit: cover; }
.scene-decor.left { left: 0; object-position: left center; }
.scene-decor.right { right: 0; object-position: right center; }
/* How the decorations come in (decor-in) and go (decor-out), each as set (enter-*, exit-*; "none": no
   change), and are set back unseen (decor-ready) to where they come in from. A slide moves to and from the
   decoration's own side, fading. Turning back mid-way, the transition reverses from where it got to. */
.decor-in .scene-decor.enter-fade { transition: opacity 0.7s ease-out; }
.decor-in .scene-decor.enter-slide { transition: opacity 0.7s ease-out, transform 0.7s cubic-bezier(0.2, 0.7, 0.2, 1); }
.decor-out .scene-decor.exit-fade { opacity: 0; transition: opacity 0.5s ease-in; }
.decor-out .scene-decor.exit-slide { opacity: 0; transition: opacity 0.5s ease-in, transform 0.5s ease-in; }
.decor-ready .scene-decor.enter-fade,
.decor-ready .scene-decor.enter-slide { opacity: 0; }
.decor-out .scene-decor.left.exit-slide,
.decor-ready .scene-decor.left.enter-slide { transform: translateX(-100%); }
.decor-out .scene-decor.right.exit-slide,
.decor-ready .scene-decor.right.enter-slide { transform: translateX(100%); }
@media (prefers-reduced-motion: reduce) {
  .scene-decor { transform: none !important; }
}
/* On the end scene the card is see-through, the scene blurred behind it and washed with a colour (the
   organizer's, animation.card_*), so the words stand out from the particles and the frame. */
.on-scene :deep(.invite-card) {
  background: color-mix(in srgb, var(--scene-card-color) var(--scene-card-opacity), transparent);
  box-shadow: none;
  -webkit-backdrop-filter: blur(0px);
  backdrop-filter: blur(0px);
  transition: backdrop-filter 0.3s ease, -webkit-backdrop-filter 0.3s ease;
}
/* The blur comes in smoothly once the card is shown. While the card fades in it can't blur the scene at all
   (a parent at part opacity hides what is behind from a backdrop filter), so it waits until the card is
   fully there (0.5 s; risen out of the cover, about 1.35 s), then comes up instead of appearing at once. */
.on-scene .stage:not(.hidden) :deep(.invite-card) {
  -webkit-backdrop-filter: blur(var(--scene-card-blur));
  backdrop-filter: blur(var(--scene-card-blur));
  transition: backdrop-filter 1.2s ease 0.5s, -webkit-backdrop-filter 1.2s ease 0.5s;
}
.on-scene .stage.revealing :deep(.invite-card) { transition-delay: 1.35s; }
@media (prefers-reduced-motion: reduce) {
  .on-scene :deep(.invite-card), .on-scene .stage:not(.hidden) :deep(.invite-card) { transition: none; }
}

/* Hidden under the intro or the cover: not scrollable. */
.scroll.still { overflow-y: hidden; }

/* Golden particles behind the card once it is open. */
.ambient { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
/* Over the intro's frames (z-index 5), under the controls. */
.ambient.over { z-index: 6; }
.scroll { z-index: 1; }
/* The cover first: the intro's frames under the cover (z-index 5), which opens onto them. */
.cover-first > .sequence { z-index: 4; }
/* Style "None" on the intro's first frame: the intro's own hint ("scroll down", or "tap") says how to go on, not
   the cover's as well. */
.cover-first > :deep(.cover.blend .hint) { visibility: hidden; }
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
/* The language button (first) keeps its own space on its right, so that space closes with it as it goes. */
.lang:last-child { margin-right: 0; }
.lang + .control { margin-left: 0; }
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
/* After .control, whose 44px minimum would otherwise hold it open as it comes and goes. */
.lang { max-width: var(--lang-width, none); min-width: 0; overflow: hidden; white-space: nowrap; margin-right: 8px; }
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
/* The language button the same way; its width follows its word, so its max-width opens and closes. */
.lang-btn-enter-active {
  transition:
    max-width 0.35s cubic-bezier(0.3, 0, 0.2, 1), margin 0.35s cubic-bezier(0.3, 0, 0.2, 1),
    padding 0.35s cubic-bezier(0.3, 0, 0.2, 1), border-width 0.35s cubic-bezier(0.3, 0, 0.2, 1),
    opacity 0.3s ease 0.15s, transform 0.3s ease 0.15s;
}
.lang-btn-leave-active {
  transition:
    opacity 0.2s ease, transform 0.2s ease,
    max-width 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s, margin 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s,
    padding 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s, border-width 0.4s cubic-bezier(0.4, 0, 0.2, 1) 0.15s;
}
.control.lang-btn-enter-from,
.control.lang-btn-leave-to { max-width: 0; min-width: 0; padding-inline: 0; margin-right: 0; border-width: 0; opacity: 0; transform: scale(0.6); }

@media (prefers-reduced-motion: reduce) {
  .stage.revealing, .stage.leaving { animation: none; }
}
</style>

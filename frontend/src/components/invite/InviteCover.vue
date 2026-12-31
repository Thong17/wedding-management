<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { contrastOn, initials, openingLanguage, type CoverBox, type CoverBoxField, type InviteConfig, type InviteImages, type InviteLanguage, type InviteOrnaments, type InviteText, type PreviewDevice } from '@/invite/config'
import { boxValue, COVER_BOX_ORDER, coverLayout, type CoverLayoutChange } from '@/invite/coverLayout'
import { maskUrl, readDrawing } from '@/invite/customOrnaments'
import { FONT_PAIRINGS, loadFonts } from '@/invite/fonts'
import type { InviteLabels } from '@/invite/labels'
import { safeCoverText } from '@/invite/richtext'
import InviteBackdropNumber from './InviteBackdropNumber.vue'
import InviteEmblem from './InviteEmblem.vue'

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
  names: Pick<InviteText, 'partner1' | 'partner2'> & Partial<Pick<InviteText, 'cover_title' | 'cover_description'>> & { language?: InviteLanguage }
  /** The guest's name from the link, per language; shown in place of "Our honoured guest". */
  guestName?: { en?: string; km?: string } | null
  images: InviteImages
  /** The invite's SVG drawings, id → markup (the guest-name card is one). */
  ornaments?: InviteOrnaments | null
  labels: InviteLabels
  namesFont: string
  fontsReady: boolean
  mode: 'idle' | 'opening' | 'closing'
  /** Whether it can be seen (false while an intro's frames still cover it): its decoration fades in once it is. */
  shown?: boolean
  /** Opening style "None" (animation.cover_blend, with an intro): no background of its own, its words on the
   * intro's frame; its words alone fade out and in (BLEND_MS). */
  blend?: boolean
  /** The screen shape it is laid out for (coverLayout.ts; the invitation's own measure): the phone's if not given. */
  screen?: PreviewDevice
  /**
   * The designer's preview: each item is a box that can be selected, moved up or down, scaled and (the description)
   * made narrower or wider, for this screen and language (emitted as `layout`, and `reset` for one item). With the
   * box names and the reset button's label. Not on the guest's page.
   */
  edit?: { labels: Record<CoverBox | 'reset', string> } | null
}>()
const emit = defineEmits<{
  open: []
  done: []
  closed: []
  layout: [change: CoverLayoutChange]
  reset: [where: { screen: PreviewDevice; lang: InviteLanguage; box: CoverBox }]
}>()

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
// How long each opening / closing takes (ms), matching the CSS below. The gatefold opens faster than it
// closes: the doors are gone well before the end of their swing, so the card is ready sooner.
const OPEN_DURATION = { gatefold: 1850, envelope: 2300, fade: 1500 } as const
const CLOSE_DURATION = { gatefold: 2300, envelope: 2300, fade: 1500 } as const
// Style "None": its words alone fade out or in, smoothly (BLEND_MS: .cover.blend's animations, below).
const BLEND_MS = 700

const anim = computed(() => props.config.animation)
// The heading at the top: the organizer's words, or the default; its size per language; its font (a font
// pairing's names font, or as before).
const lang = computed(() => props.names.language ?? openingLanguage(props.config))
const heading = computed(() => props.names.cover_title || props.labels.invitation)
// The organizer's description (from the designer's text editor), in the language shown: cleaned again before it is
// drawn as HTML; none, nothing drawn.
const description = computed(() => safeCoverText(props.names.cover_description))
// Each item's place, scale and width on this screen, in this language (its own where set, else the cover's fields).
const screenShown = computed<PreviewDevice>(() => props.screen ?? 'phone')
const layout = computed(() => coverLayout(props.config, screenShown.value, lang.value))
// Its font in the language shown: the cover's usual (none set here), the invitation's text font, or a pairing's names font.
const descFontChoice = computed(() => (lang.value === 'km' ? anim.value.cover_desc_font_km : anim.value.cover_desc_font_en) ?? 'default')
const descStyle = computed(() => {
  const choice = descFontChoice.value
  const line = lang.value === 'km' ? anim.value.cover_desc_line_km : anim.value.cover_desc_line_en
  let fontFamily: string | undefined
  if (choice === 'invitation') fontFamily = FONT_PAIRINGS[props.config.design.font]?.text
  else if (choice !== 'default' && FONT_PAIRINGS[choice]) {
    const pairing = FONT_PAIRINGS[choice]
    fontFamily = lang.value === 'en' && pairing.latin ? pairing.latin.names : pairing.names
  }
  return { fontFamily, '--desc-line': line != null ? line / 100 : undefined }
})
watch(
  descFontChoice,
  (font) => {
    if (font !== 'default' && font !== 'invitation') void loadFonts(font)
  },
  { immediate: true },
)
// "Our honoured guest", or the guest's name from the link: in the language shown, else the other language's.
const guestLine = computed(() => {
  const names = props.guestName ?? {}
  const own = lang.value === 'km' ? names.km : names.en
  const other = lang.value === 'km' ? names.en : names.km
  return own || other || props.labels.honouredGuest
})
// The heading's font in the language shown (each language has its own).
// In the invitation's font (cover_title_follow_*), as the names on the cover; else its own, if any.
const headingFollows = computed(() => (lang.value === 'km' ? props.config.design.cover_title_follow_km : props.config.design.cover_title_follow_en))
const headingFontChoice = computed(() =>
  headingFollows.value ? undefined : lang.value === 'km' ? props.config.design.cover_title_font_km : props.config.design.cover_title_font_en,
)
const headingFont = computed(() => {
  if (headingFollows.value) return props.namesFont
  const font = headingFontChoice.value
  if (!font || font === 'default') return undefined
  const pairing = FONT_PAIRINGS[font]
  return lang.value === 'en' && pairing.latin ? pairing.latin.names : pairing.names
})
const headingStyle = computed(() => ({
  '--heading-scale': layout.value.title.size / 100,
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
// The style played: the organizer's, or (style "None") the fade, on the words alone.
const playedStyle = computed(() => (props.blend ? 'fade' : anim.value.style))
const style = computed(() => (reduced ? 'reduced' : playedStyle.value))
// (Not with style "None": the cover picture would hide the intro's frame.)
const coverImage = computed(() => (anim.value.cover_image != null && !props.blend ? props.images[String(anim.value.cover_image)] : null))
const coverDecor = computed(() => (anim.value.cover_decor != null ? props.images[String(anim.value.cover_decor)] ?? null : null))
// The decoration fades in once it has loaded (a new one chosen in the editor fades in again).
const decorLoaded = ref(false)
watch(coverDecor, () => (decorLoaded.value = false))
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
const guestStyle = computed(() => ({ '--guest-scale': layout.value.guest.size / 100 }))
const guestFit = computed(() => Math.max(0.55, Math.min(1, 16 / guestLine.value.length)))
const emblemImage = computed(() => (anim.value.emblem_image != null ? props.images[String(anim.value.emblem_image)] : null))
// The cover's text and accent colours: its own, else cream or dark to suit its colour, and Appearance's accent.
const ink = computed(() => anim.value.cover_text_color || contrastOn(anim.value.cover_color))
const gold = computed(() => anim.value.cover_accent || props.config.design.accent)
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
    const ms = reduced ? 450 : props.blend ? BLEND_MS : (mode === 'opening' ? OPEN_DURATION : CLOSE_DURATION)[playedStyle.value]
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
watch([style, () => props.fontsReady, names, layout], () => nextTick(measureFlap))
onBeforeUnmount(() => resizes?.disconnect())

/*
 * The designer's preview (edit): a layer over the cover with a box around each item, measured from the items
 * themselves (their words, not their full-width lines) every frame while it shows (fonts, pictures and the seal's
 * breathing change them). Clicking a box selects it; dragging it moves it up or down, its corner scales it, the
 * description's sides make it narrower or wider. Values in the same units as the cover's own fields.
 */
interface EditRect { box: CoverBox; x: number; y: number; w: number; h: number }
const editing = computed(() => !!props.edit && props.mode === 'idle')
const selected = ref<CoverBox | null>(null)
const editRects = ref<EditRect[]>([])
// The preview's scale undone for the handles and the chip, so they keep their size on screen.
const editZoom = ref(1)
const BOX_SELECTOR: Record<CoverBox, string> = {
  title: '.face .eyebrow',
  emblem: '.face .seal',
  names: '.face .names',
  guest: '.face .guest',
  desc: '.face .description',
  hint: ':scope > .hint',
}
const PAD = 6
function measureBoxes() {
  const cover = root.value
  if (!cover) return
  const outer = cover.getBoundingClientRect()
  // The preview frame is scaled down (InvitePreviewFrame): the layer's own pixels are the cover's.
  const k = cover.offsetWidth ? outer.width / cover.offsetWidth : 1
  if (!k) return
  const zoom = Math.round((1 / k) * 100) / 100
  if (zoom !== editZoom.value) editZoom.value = zoom
  const rects: EditRect[] = []
  for (const box of COVER_BOX_ORDER) {
    if (box === 'guest' && !anim.value.cover_guest) continue
    const el = cover.querySelector<HTMLElement>(BOX_SELECTOR[box])
    if (!el) continue
    let r: DOMRect
    if (box === 'emblem' || box === 'desc') r = el.getBoundingClientRect()
    else {
      const range = document.createRange()
      range.selectNodeContents(el)
      r = range.getBoundingClientRect()
    }
    if (!r.width && !r.height) continue
    rects.push({
      box,
      x: Math.round((r.left - outer.left) / k) - PAD,
      y: Math.round((r.top - outer.top) / k) - PAD,
      w: Math.round(r.width / k) + PAD * 2,
      h: Math.round(r.height / k) + PAD * 2,
    })
  }
  const same = rects.length === editRects.value.length && rects.every((r, i) => {
    const o = editRects.value[i]!
    return o.box === r.box && o.x === r.x && o.y === r.y && o.w === r.w && o.h === r.h
  })
  if (!same) editRects.value = rects
}
let frame = 0
function measureLoop() {
  measureBoxes()
  frame = requestAnimationFrame(measureLoop)
}

// The click that ends a drag is not a click (it may land on another box, or beside one, as the box moved).
let dragged = false
function change(box: CoverBox, field: CoverBoxField, value: number) {
  const next = boxValue(box, field, value)
  if (drag) dragged = true
  if (next === layout.value[box][field]) return
  emit('layout', { screen: screenShown.value, lang: lang.value, box, field, value: next })
}
type DragKind = 'move' | 'scale' | 'left' | 'right'
let drag: { box: CoverBox; kind: DragKind; x: number; y: number; start: number; rect: DOMRect; cx: number; cy: number; d0: number } | null = null
function startDrag(e: PointerEvent, box: CoverBox, kind: DragKind) {
  if (e.button > 0 || !root.value) return
  e.preventDefault()
  selected.value = box
  const target = (e.currentTarget as HTMLElement).closest<HTMLElement>('.edit-box')
  const b = target?.getBoundingClientRect()
  const cx = b ? b.left + b.width / 2 : e.clientX
  const cy = b ? b.top + b.height / 2 : e.clientY
  const field: CoverBoxField = kind === 'move' ? 'y' : kind === 'scale' ? 'size' : 'width'
  drag = {
    box,
    kind,
    x: e.clientX,
    y: e.clientY,
    start: layout.value[box][field],
    rect: root.value.getBoundingClientRect(),
    cx,
    cy,
    d0: Math.max(8, Math.hypot(e.clientX - cx, e.clientY - cy)),
  }
  // Kept on the box or handle, so letting go outside the window still ends the drag.
  try {
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  } catch {
    // not this pointer (a synthetic event): the window's listeners below still end it
  }
  window.addEventListener('pointermove', onDrag)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
  window.addEventListener('blur', endDrag)
}
function onDrag(e: PointerEvent) {
  const d = drag
  if (!d) return
  if (d.kind === 'move') change(d.box, 'y', d.start + ((e.clientY - d.y) / d.rect.height) * 100)
  else if (d.kind === 'scale') {
    const raw = d.start * (Math.hypot(e.clientX - d.cx, e.clientY - d.cy) / d.d0)
    change(d.box, 'size', d.box === 'desc' ? raw : Math.round(raw / 5) * 5)
  } else {
    const dx = (e.clientX - d.x) * (d.kind === 'right' ? 1 : -1)
    change(d.box, 'width', d.start + ((dx * 2) / d.rect.width) * 100)
  }
}
function endDrag() {
  if (drag && dragged) setTimeout(() => (dragged = false), 0)
  else dragged = false
  drag = null
  window.removeEventListener('pointermove', onDrag)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  window.removeEventListener('blur', endDrag)
}
watch(
  editing,
  (on) => {
    cancelAnimationFrame(frame)
    if (on) frame = requestAnimationFrame(measureLoop)
    else {
      selected.value = null
      editRects.value = []
      endDrag()
    }
  },
  { immediate: true },
)
// A click on the cover outside the boxes: lets go of the one selected, else opens the cover as usual.
function onLayerClick() {
  if (dragged) return
  if (selected.value) selected.value = null
  else emit('open')
}
function onEditKey(e: KeyboardEvent) {
  const box = selected.value
  if (!editing.value || !box) return
  const t = e.target as HTMLElement | null
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
  if (e.key === 'Escape') selected.value = null
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    change(box, 'y', layout.value[box].y + (e.key === 'ArrowUp' ? -1 : 1))
  }
}
// A press anywhere outside the cover (the designer's form) lets go of the box, and with it the arrow keys.
function onPressOutside(e: PointerEvent) {
  if (selected.value && root.value && !root.value.contains(e.target as Node)) selected.value = null
}
function listenEditKeys(on: boolean) {
  window[on ? 'addEventListener' : 'removeEventListener']('keydown', onEditKey as EventListener)
  window[on ? 'addEventListener' : 'removeEventListener']('pointerdown', onPressOutside as EventListener, true)
}
watch(editing, listenEditKeys, { immediate: true })
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  endDrag()
  listenEditKeys(false)
})
const chipValue = (box: CoverBox) => {
  const l = layout.value[box]
  return box === 'desc' ? `${l.size}px · ${l.width}%` : `${l.size}%`
}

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
    :class="[`style-${style}`, { opening: mode === 'opening', closing: mode === 'closing', 'no-emblem': anim.emblem === 'none', blend }]"
    :style="{
      '--flap-tip': flapTip != null ? `${flapTip}px` : undefined,
      '--cover': anim.cover_color,
      '--ink': ink,
      '--gold': gold,
      '--title-y': layout.title.y,
      '--names-y': layout.names.y,
      '--guest-y': layout.guest.y,
      '--hint-y': layout.hint.y,
      '--desc-at': layout.desc.y,
      '--desc-width': layout.desc.width,
      '--desc-px': layout.desc.size,
      '--cover-names-scale': layout.names.size / 100,
      '--seal-y': layout.emblem.y,
      '--seal-scale': layout.emblem.size / 100,
      '--hint-scale': layout.hint.size / 100,
    }"
    role="button"
    tabindex="0"
    :aria-label="labels.tapToOpen"
    @click="!moving && emit('open')"
    @keydown="onKey"
  >
    <div v-for="leaf in leaves" :key="leaf" class="leaf" :class="`leaf-${leaf}`">
      <!-- The same face in every leaf; each gatefold door shows its half of it. -->
      <div class="panel">
      <div class="face">
        <div class="texture" />
        <img v-if="coverImage" class="cover-image" :src="coverImage" alt="" />
        <!-- The cover's frame, with the corner and top ornaments of the invitation's frame style (ornate.css);
             the corners sit as far from the border as on the card (design.ornate_spacing). Not with the
             organizer's own decoration, nor with their cover picture unless asked (cover_frame; then with a
             shade over the picture), nor when the organizer turns the border off (cover_border). -->
        <div v-if="(!coverImage || anim.cover_frame) && !coverDecor && anim.cover_border" class="frame" :class="{ shaded: !!coverImage }" :style="{ '--ornate-spacing': config.design.ornate_spacing }"><span class="ornate-corners" /><span class="ornate-top" /></div>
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
              :accent="gold"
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
          <!-- The organizer's description: anywhere from the top to the bottom, as wide as set (cover_desc_*). -->
          <!-- eslint-disable-next-line vue/no-v-html -- kept to an allow-list (safeCoverText), on the server too -->
          <div v-if="description" class="description" :class="{ ready: fontsReady }" :style="descStyle" v-html="description" />
        </div>
        <!-- The organizer's decoration, in front of the words (its transparent parts show them). -->
        <img v-if="coverDecor" class="cover-decor" :class="{ loaded: decorLoaded && shown !== false, handed: mode !== 'idle' }" :src="coverDecor" alt="" @load="decorLoaded = true" />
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
          :accent="gold"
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
    <p class="hint" :class="{ ready: fontsReady }">{{ labels.tapToOpen }}</p>
    <!-- The designer's preview: a box around each item, to select, move, scale and (the description) resize it. -->
    <!-- Touches stay here: the invitation's own swipes (open, back to the intro) would take a box's drag. -->
    <div v-if="editing" class="edit-layer" :style="{ '--edit-zoom': editZoom }" @click.stop="onLayerClick" @touchstart.stop @touchmove.stop @touchend.stop>
      <div
        v-for="r in editRects"
        :key="r.box"
        class="edit-box"
        :class="{ selected: selected === r.box }"
        :data-box="r.box"
        :style="{ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }"
        @pointerdown.stop="startDrag($event, r.box, 'move')"
        @click.stop="!dragged && (selected = r.box)"
      >
        <template v-if="selected === r.box">
          <span class="edit-handle scale" data-handle="scale" @pointerdown.stop="startDrag($event, r.box, 'scale')" />
          <template v-if="r.box === 'desc'">
            <span class="edit-handle side left" data-handle="left" @pointerdown.stop="startDrag($event, r.box, 'left')" />
            <span class="edit-handle side right" data-handle="right" @pointerdown.stop="startDrag($event, r.box, 'right')" />
          </template>
          <span class="edit-chip" :class="{ below: r.y < 40 }" @pointerdown.stop>
            {{ edit!.labels[r.box] }} · {{ chipValue(r.box) }}
            <button type="button" @click.stop="emit('reset', { screen: screenShown, lang, box: r.box })">{{ edit!.labels.reset }}</button>
          </span>
        </template>
      </div>
    </div>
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
/* Opening: taps, touches and the wheel go through it to the invitation rising out of it, which can be scrolled
   at once (not only once the cover has finished). */
.cover.opening { pointer-events: none; }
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
/* Style "None": no cover of its own, its words on the intro's frame behind (and no paper texture). */
.cover.blend .face { background: transparent; }
.cover.blend .texture { display: none; }
/* Its words fade out (and in again) as one, gently: no flare, no zoom (BLEND_MS). */
.cover.blend.opening:not(.style-reduced) { animation: words-fade 0.7s ease-in-out forwards; }
.cover.blend.closing:not(.style-reduced) { animation: words-fade 0.7s ease-in-out reverse both; }
.cover.blend.opening .seal, .cover.blend.closing .seal { animation: none; }
@keyframes words-fade { to { opacity: 0; } }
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
/* The organizer's own cover picture, behind the words; and their decoration (see-through), in front of them,
   taps going through it to the cover. */
.cover-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.frame.shaded::before {
  content: '';
  position: absolute;
  inset: -28px;
  background: linear-gradient(to bottom, rgb(0 0 0 / 0.15), rgb(0 0 0 / 0.45));
  z-index: -1;
}
.cover-decor {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: 4; pointer-events: none;
  opacity: 0;
  transform: scale(1.03);
  transition: opacity 1.4s ease 0.2s, transform 1.8s cubic-bezier(0.2, 0.7, 0.2, 1) 0.2s;
}
.cover-decor.loaded { opacity: 1; transform: none; }
/* Opening or closing: the invitation's copy of it, in the same place, stays in front instead (it doesn't
   leave with the cover). Hidden at once, its fade left as it was. */
.cover-decor.handed { visibility: hidden; }
@media (prefers-reduced-motion: reduce) {
  .cover-decor { transform: none; transition: opacity 0.4s ease; }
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
/*
 * Each line has a place of its own, in % of the cover's height (its middle there), so a bigger or smaller line
 * never moves the others: the heading near the top, the seal, the names and the guest lines below it (higher
 * without a seal, as they used to sit), and "tap to open" near the bottom. The organizer moves each up or down
 * from there, in the language shown (cover_title_y_km / _en, _names_y_*, _guest_y_*, _hint_y_*: % of the cover's
 * height); the seal stays put.
 */
.cover { --seal-at: 37%; --names-at: 53%; --guest-at: 66%; --seal-size: calc(clamp(80px, 21vmin, 128px) * var(--seal-scale, 1)); }
.cover.no-emblem { --names-at: 44%; --guest-at: 57%; }
.eyebrow {
  position: absolute;
  top: calc(clamp(52px, 11%, 104px) + var(--title-y, 0) * 1%);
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
/* Centred on its place by margins, not a transform, so its animations keep theirs and the envelope's flap can
   measure where it is (measureFlap). */
.seal {
  position: absolute;
  left: 50%;
  top: calc(var(--seal-at) + var(--seal-y, 0) * 1%);
  width: var(--seal-size);
  margin: calc(var(--seal-size) / -2) 0 0 calc(var(--seal-size) / -2);
  aspect-ratio: 1;
  animation: seal-breathe 3.2s ease-in-out infinite;
}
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
  position: absolute;
  left: 24px;
  right: 24px;
  top: calc(var(--names-at) + var(--names-y, 0) * 1%);
  transform: translateY(-50%);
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
.guest {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  position: absolute;
  left: 24px;
  right: 24px;
  top: calc(var(--guest-at) + var(--guest-y, 0) * 1%);
  transform: translateY(-50%);
}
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
  bottom: calc(clamp(36px, 8%, 64px) - var(--hint-y, 0) * 1%);
  margin: 0;
  text-align: center;
  font-family: 'Cormorant Garamond', 'Apple Khmer', 'Suwannaphum', serif;
  font-size: calc(0.95rem * var(--hint-scale, 1));
  letter-spacing: 0.08em;
  color: color-mix(in srgb, var(--ink) 80%, transparent);
  animation: hint-pulse 2.4s ease-in-out infinite;
}
/* Text waits for its font so it never shows in a fallback first. */
.eyebrow, .names, .guest, .hint, .description { opacity: 0; transition: opacity 0.6s ease; }
.eyebrow.ready, .names.ready, .guest.ready, .description.ready { opacity: 1; }
.hint.ready { opacity: 1; }
.opening .hint, .closing .hint { opacity: 0; transition-duration: 0.3s; }
.eyebrow:lang(km), .hint:lang(km) { letter-spacing: 0; text-transform: none; }

/*
 * The organizer's description: its middle at --desc-at % of the cover's height (0 its top, 100 its bottom), as wide as
 * --desc-width % of it, centred. In the cover's text colour unless a word has its own; aligned, sized and coloured as
 * the editor wrote it (richtext.ts safeCoverText: al-*, sz-* or --fs, a hex colour). Its sizes are in pixels on a phone
 * (--desc-px, a word's --fs): --desc-unit is one of them, a pixel up to a cover 380 wide, growing with a wider one to
 * 1.25 px (as the cover's other lines grow).
 */
.description {
  position: absolute;
  left: 50%;
  top: calc(var(--desc-at, 62) * 1%);
  width: calc(var(--desc-width, 80) * 1%);
  transform: translate(-50%, -50%);
  font-family: 'Cormorant Garamond', 'Apple Khmer', 'Suwannaphum', serif;
  --desc-unit: clamp(1px, calc(100cqi / 380), 1.25px);
  font-size: calc(var(--desc-px, 15) * var(--desc-unit));
  line-height: var(--desc-line, 1.55);
  color: var(--ink);
  text-align: center;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.3);
  overflow-wrap: anywhere;
}
.description:lang(km) { line-height: var(--desc-line, 1.85); }
.description :deep(p) { margin: 0 0 0.4em; }
.description :deep(p:last-child) { margin-bottom: 0; }
.description :deep(ul), .description :deep(ol) { margin: 0.2em 0 0.4em; padding-left: 1.3em; text-align: left; display: inline-block; }
.description :deep(.al-left) { text-align: left; }
.description :deep(.al-center) { text-align: center; }
.description :deep(.al-right) { text-align: right; }
.description :deep(.sz-s) { font-size: 0.8em; }
.description :deep(.sz-l) { font-size: 1.3em; }
.description :deep(.sz-xl) { font-size: 1.7em; }
.description :deep([style*='--fs']) { font-size: calc(var(--fs) * var(--desc-unit)); }
/* The decorative line: gold, fading at its ends, with a small diamond in its middle (like the royal divider). */
.description :deep(hr) {
  position: relative;
  height: 1px;
  margin: 0.8em auto;
  width: 80%;
  border: 0;
  overflow: visible;
  background: linear-gradient(90deg, transparent, var(--gold) 20%, var(--gold) 80%, transparent);
}
.description :deep(hr)::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 7px;
  height: 7px;
  background: var(--gold);
  transform: translate(-50%, -50%) rotate(45deg);
}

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
.style-envelope .seal { z-index: 2; }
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

/* The designer's preview: the boxes over the cover's items (edit). Above everything on the cover. */
.edit-layer { position: absolute; inset: 0; z-index: 20; cursor: default; }
.edit-box {
  position: absolute;
  border: 1px dashed rgb(255 255 255 / 0.45);
  border-radius: 6px;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.25);
  cursor: grab;
  touch-action: none;
  transition: border-color 0.15s ease;
}
.edit-box:hover { border-color: rgb(255 255 255 / 0.9); }
.edit-box.selected { z-index: 1; border: calc(2px * var(--edit-zoom, 1)) solid var(--gold); box-shadow: 0 0 0 1px rgb(0 0 0 / 0.4), 0 0 18px rgb(0 0 0 / 0.25); }
.edit-box.selected:active { cursor: grabbing; }
.edit-handle {
  position: absolute;
  --z: var(--edit-zoom, 1);
  width: calc(14px * var(--z));
  height: calc(14px * var(--z));
  border-radius: 50%;
  background: #fff;
  border: 2px solid var(--gold);
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.4);
  touch-action: none;
}
.edit-handle.scale { right: calc(-8px * var(--z)); bottom: calc(-8px * var(--z)); cursor: nwse-resize; }
.edit-handle.side { top: 50%; margin-top: calc(-10px * var(--z)); width: calc(8px * var(--z)); height: calc(20px * var(--z)); border-radius: calc(4px * var(--z)); cursor: ew-resize; }
.edit-handle.side.left { left: calc(-5px * var(--z)); }
.edit-handle.side.right { right: calc(-5px * var(--z)); }
.edit-chip {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px * var(--edit-zoom, 1));
  transform: translateX(-50%) scale(var(--edit-zoom, 1));
  transform-origin: 50% 100%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px 4px 10px;
  border-radius: 999px;
  background: rgb(20 17 19 / 0.88);
  color: #f6efe3;
  font: 600 12px/1.2 system-ui, sans-serif;
  letter-spacing: 0;
  text-transform: none;
  white-space: nowrap;
  cursor: default;
}
.edit-chip.below { bottom: auto; top: calc(100% + 8px * var(--edit-zoom, 1)); transform-origin: 50% 0; }
.edit-chip button {
  border: 0;
  border-radius: 999px;
  padding: 3px 9px;
  min-height: 0;
  background: rgb(255 255 255 / 0.14);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.edit-chip button:hover { background: rgb(255 255 255 / 0.24); }
</style>

<script setup lang="ts">
import axios from 'axios'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave } from 'vue-router'
import { invitesApi, openingsApi } from '@/api/endpoints'
import { errorMessage } from '@/api/http'
import type { ApiEvent, ApiInvite } from '@/api/types'
import AppDatePicker from '@/components/AppDatePicker.vue'
import AppDialog from '@/components/AppDialog.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppSelect from '@/components/AppSelect.vue'
import AppInputIcon from '@/components/AppInputIcon.vue'
import AppSkeleton from '@/components/AppSkeleton.vue'
import AppTooltip from '@/components/AppTooltip.vue'
import {
  CARD_STYLES,
  ROUTE_STYLES,
  ORNATE_AREAS,
  ORNATE_STYLES,
  ORNATE_VARIANTS,
  STYLE_TONES,
  GUEST_CARD_TONES,
  CORNERS,
  STYLES_WITH_VARIANTS,
  EMBLEMS,
  PARTICLE_STYLES,
  FONTS,
  COVER_TITLE_FONTS,
  LANGUAGES,
  MAX_BANK_QRS,
  MAX_GALLERY,
  MAX_MOMENTS,
  MAX_PARTS,
  MUSIC,
  OPENING_STYLES,
  REVEAL_EFFECTS,
  COVER_DESC_FONTS,
  contrastOn,
  newMoment,
  newPart,
  withDefaults as fillDefaults,
  type BankQr,
  type BankQrFiles,
  type CoverTitleFont,
  type OpeningStyle,
  type InviteConfig,
  type InviteImages,
  type InviteOrnaments,
  type InviteOpenings,
  type InviteLanguage,
  type ProgrammePart,
  type PreviewDevice,
} from '@/invite/config'
import { convertPicture } from '@/invite/frames'
import { inviteLabels } from '@/invite/labels'
import { copyText } from '@/utils/clipboard'
import { confirmDialog } from '@/utils/confirmDialog'
import { decodeQrImage } from '@/utils/decodeQrImage'
import { resizeImage } from '@/utils/resizeImage'
import { parseKhqr } from '@/offline/inviteQr'
import { pictureSvg } from '@/invite/customOrnaments'
import { toast } from '@/utils/toast'
import InvitationView from './InvitationView.vue'
import InviteFunctionsEditor from './InviteFunctionsEditor.vue'
import InviteImagePicker from './InviteImagePicker.vue'
import CoverTextEditor from './CoverTextEditor.vue'
import InvitePreviewFrame from './InvitePreviewFrame.vue'

/**
 * The event's e-invite editor: settings on the left, a live preview beside them, and Save draft /
 * Preview / Publish on top. Guests see only what was last published; the draft can be changed freely.
 */
const props = defineProps<{ event: ApiEvent }>()
const { t } = useI18n()

const loading = ref(true)
const loadError = ref<string | null>(null)
const invite = ref<ApiInvite | null>(null)
const draft = ref<InviteConfig>(fillDefaults(null))
const images = ref<InviteImages>({})
// The Custom frame design's SVG drawings, id → markup (the previews build the gold masks from it).
const ornaments = ref<InviteOrnaments>({})
// Protected bank QR codes: id → their checked link and the account name from the KHQR.
const bankQrFiles = ref<BankQrFiles>({})
const slug = ref('')
const savedKey = ref('')
const saving = ref(false)
const publishing = ref(false)
const fieldErrors = ref<Record<string, string>>({})

const keyOf = () => JSON.stringify({ draft: draft.value, slug: slug.value || null })
const dirty = computed(() => !loading.value && keyOf() !== savedKey.value)
const published = computed(() => invite.value?.status === 'published')
const publicUrl = computed(() => (invite.value?.slug ? `${location.origin}/e-invite/${invite.value.slug}` : ''))
const status = computed(() => {
  if (!published.value) return { label: t('invite.statusDraft'), cls: 'badge-neutral' }
  if (dirty.value || invite.value?.has_changes) return { label: t('invite.statusChanges'), cls: 'badge-pending' }
  return { label: t('invite.statusPublished'), cls: 'badge-synced' }
})

function apply(data: ApiInvite) {
  invite.value = data
  draft.value = fillDefaults(data.draft)
  images.value = { ...data.images }
  ornaments.value = { ...data.ornaments }
  bankQrFiles.value = { ...data.bank_qr_files }
  slug.value = data.slug ?? ''
  savedKey.value = keyOf()
}

// The library's opening animations on offer (Config → Opening animations), and those this invite uses
// (also ones no longer offered), by id: the previews play the chosen one.
const libraryOpenings = ref<InviteOpenings>({})
const openings = computed<InviteOpenings>(() => ({ ...invite.value?.openings, ...libraryOpenings.value }))
async function loadOpenings() {
  try {
    libraryOpenings.value = Object.fromEntries((await openingsApi.list()).map((o) => [String(o.id), o]))
  } catch {
    // Not fatal: the drawn openings remain, and one already chosen still plays (from the invite's own).
  }
}

async function load() {
  loading.value = true
  loadError.value = null
  void loadOpenings()
  try {
    apply(await invitesApi.get(props.event.id))
    editLang.value = draft.value.content.language_lock || draft.value.content.language // locked: that language
  } catch (err) {
    loadError.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}
onMounted(load)

/** Field errors come back as {"content.maps_url": "..."}; anything else is a general error. */
function handleError(err: unknown) {
  if (axios.isAxiosError(err) && err.response?.status === 409) {
    const current = (err.response.data as { current?: ApiInvite }).current
    if (current) apply(current)
    toast(t('invite.conflict'), 'error', 6000)
    return
  }
  if (axios.isAxiosError(err) && err.response?.status === 403 && (err.response.data as { code?: string })?.code === 'bank_qrs_locked') {
    toast(t('invite.bankLockedError'), 'error', 6000)
    return
  }
  if (axios.isAxiosError(err) && err.response?.status === 400 && err.response.data && typeof err.response.data === 'object') {
    const data = err.response.data as Record<string, unknown>
    fieldErrors.value = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? String(v[0]) : String(v)]))
    toast(Object.values(fieldErrors.value)[0] ?? t('invite.checkFields'), 'error', 6000)
    return
  }
  toast(errorMessage(err), 'error')
}

async function save(quiet = false): Promise<boolean> {
  saving.value = true
  fieldErrors.value = {}
  try {
    apply(await invitesApi.save(props.event.id, { draft: draft.value, slug: slug.value || null, revision: invite.value?.revision ?? 0 }))
    if (!quiet) toast(t('invite.saved'))
    return true
  } catch (err) {
    handleError(err)
    return false
  } finally {
    saving.value = false
  }
}

async function publish() {
  publishing.value = true
  try {
    if ((dirty.value || !invite.value?.revision) && !(await save(true))) return
    const first = !published.value
    apply(await invitesApi.publish(props.event.id, invite.value!.revision))
    toast(first ? t('invite.publishedFirst') : t('invite.republished'))
  } catch (err) {
    handleError(err)
  } finally {
    publishing.value = false
  }
}

async function unpublish() {
  const ok = await confirmDialog({ message: t('invite.unpublishConfirm'), confirmText: t('invite.unpublish'), danger: true })
  if (!ok) return
  try {
    const keep = { draft: draft.value, slug: slug.value }
    const wasDirty = dirty.value
    apply(await invitesApi.unpublish(props.event.id))
    // Unsaved edits stay in the editor.
    if (wasDirty) {
      draft.value = keep.draft
      slug.value = keep.slug
    }
    toast(t('invite.unpublished'), 'info')
  } catch (err) {
    handleError(err)
  }
}

async function copyLink() {
  if (await copyText(publicUrl.value)) toast(t('invite.copied'))
  else toast(t('invite.copyFailed'), 'error')
}

// Pictures: shrunk in the browser first, then uploaded; the design refers to them by id.
const uploading = ref<string | null>(null)
type UploadKind = 'hero' | 'gallery' | 'cover' | 'decor' | 'emblem' | 'bank0' | 'bank1'
// Logos and bank QR codes stay sharp PNGs (a blurred QR code would not scan); photos become JPEGs.
const SHRINK: Partial<Record<UploadKind, Parameters<typeof resizeImage>[1]>> = {
  emblem: { maxSide: 600, type: 'image/png' },
  bank0: { maxSide: 1400, type: 'image/png' },
  bank1: { maxSide: 1400, type: 'image/png' },
}
const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
async function upload(file: File, kind: UploadKind) {
  uploading.value = kind
  try {
    if (kind === 'bank0' || kind === 'bank1') return await uploadBankQr(file, Number(kind.slice(4)))
    // The cover decoration is drawn over the words: kept see-through (WebP or PNG), and refused if it isn't.
    const blob =
      kind === 'decor'
        ? await convertPicture(file, { alpha: true }).then(
            ({ blob, transparent }) => {
              if (!transparent) throw new Error(t('invite.coverDecorOpaque'))
              return blob
            },
            () => {
              throw new Error(t('invite.unreadable'))
            },
          )
        : await resizeImage(file, SHRINK[kind] ?? { maxSide: 2000 }).catch(() => {
            throw new Error(t('invite.unreadable'))
          })
    const { id, url } = await invitesApi.uploadImage(props.event.id, blob)
    images.value = { ...images.value, [String(id)]: url }
    const c = draft.value
    if (kind === 'hero') c.content.hero_photo = id
    else if (kind === 'gallery') c.content.gallery = [...c.content.gallery, id]
    else if (kind === 'cover') c.animation.cover_image = id
    else if (kind === 'decor') c.animation.cover_decor = id
    else {
      c.animation.emblem_image = id
      c.animation.emblem = 'image'
    }
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    uploading.value = null
  }
}
// The Custom frame design: the organizer's own SVG corner, top ornament and divider (cleaned by the server).
type OrnamentPiece = 'corner' | 'top' | 'divider'
const ORNAMENT_PIECES: OrnamentPiece[] = ['corner', 'top', 'divider']
const SVG_MAX_BYTES = 100 * 1024
// A PNG (or JPEG, WebP) piece: shrunk (kept a PNG, so its transparency stays) and wrapped in an SVG drawing.
const PICTURE_MAX_BYTES = 5 * 1024 * 1024
const WRAPPED_MAX_BYTES = 1024 * 1024
async function pictureAsSvg(file: File, maxSide: number): Promise<File> {
  const blob = await resizeImage(file, { maxSide, type: 'image/png' })
  const bitmap = await createImageBitmap(blob)
  const { width, height } = bitmap
  bitmap.close()
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return new File([pictureSvg(dataUrl, width, height)], 'ornament.svg', { type: 'image/svg+xml' })
}
// A drawing (SVG, or a picture wrapped in one) for a Custom piece or the cover's guest-name card, so the
// card too can be painted gold. The card is shown larger, so its picture is kept larger.
type DrawingTarget = OrnamentPiece | 'guestCard'
async function uploadOrnament(file: File, piece: DrawingTarget) {
  const picture = !isSvg(file)
  if (file.size > (picture ? PICTURE_MAX_BYTES : SVG_MAX_BYTES)) {
    toast(t(picture ? 'invite.custom.pictureTooBig' : 'invite.custom.tooBig'), 'error')
    return
  }
  uploading.value = piece === 'guestCard' ? piece : `ornament-${piece}`
  try {
    if (picture) {
      file = await pictureAsSvg(file, piece === 'guestCard' ? 1200 : 800).catch(() => {
        throw new Error(t('invite.unreadable'))
      })
      if (file.size > WRAPPED_MAX_BYTES) throw new Error(t('invite.custom.pictureTooBig'))
    }
    const { id, url, markup } = await invitesApi.uploadOrnament(props.event.id, file)
    images.value = { ...images.value, [String(id)]: url }
    ornaments.value = { ...ornaments.value, [String(id)]: markup }
    if (piece === 'guestCard') draft.value.animation.cover_guest_card = id
    else draft.value.design[`custom_${piece}`] = id
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    uploading.value = null
  }
}
const cornerOptions = computed(() => CORNERS.map((v) => ({ value: v, label: t(`invite.custom.corners.${v}`) })))
const guestCardToneOptions = computed(() => GUEST_CARD_TONES.map((v) => ({ value: v, label: t(`invite.guestCardTones.${v}`) })))
const imageUrl = (id: number | null) => (id != null ? images.value[String(id)] ?? null : null)

// Bank QR codes: slot 1 and 2. Replacing one keeps its label; removing the first moves the second up.
const bankSlots = computed(() => Array.from({ length: Math.min(MAX_BANK_QRS, draft.value.content.bank_qrs.length + 1) }, (_, i) => i))
function setBankQr(slot: number, qr: number) {
  const list = draft.value.content.bank_qrs
  list.splice(slot, 1, { qr, label: list[slot]?.label ?? '' })
}
/**
 * A bank QR code: its KHQR text is read from the picture here (the server checks its checksum and keeps it
 * with the picture, so the code can't be swapped later without guests being told it's invalid).
 */
async function uploadBankQr(file: File, slot: number) {
  const payload = await decodeQrImage(file)
  if (!payload || !parseKhqr(payload)) throw new Error(t('invite.bankNotKhqr'))
  const blob = await resizeImage(file, SHRINK[slot === 0 ? 'bank0' : 'bank1']!).catch(() => {
    throw new Error(t('invite.unreadable'))
  })
  const { id, url, account_name } = await invitesApi.uploadBankQr(props.event.id, blob, payload.trim())
  bankQrFiles.value = { ...bankQrFiles.value, [String(id)]: { url, account_name } }
  setBankQr(slot, id)
}
const bankQrUrl = (qr: BankQr | undefined) =>
  !qr ? null : 'qr' in qr ? bankQrFiles.value[String(qr.qr)]?.url ?? null : imageUrl(qr.image)
const bankAccount = (qr: BankQr | undefined) => (qr && 'qr' in qr ? bankQrFiles.value[String(qr.qr)]?.account_name ?? '' : '')
const isLegacyBankQr = (qr: BankQr | undefined) => !!qr && !('qr' in qr)
function removeBankQr(slot: number) {
  draft.value.content.bank_qrs = draft.value.content.bank_qrs.filter((_, i) => i !== slot)
}
// The bank QR lock: only the event's owner may change the gift accounts (or turn the lock off). New invites start locked.
const canManageBankQrs = computed(() => invite.value?.can_manage_bank_qrs ?? !!props.event.full_access)
const bankQrsLocked = computed(() => invite.value?.bank_qrs_locked ?? true)
const bankQrsReadOnly = computed(() => bankQrsLocked.value && !canManageBankQrs.value)
// Slots to show: a locked designer only sees the codes there are (no empty "add" slot).
const shownBankSlots = computed(() => (bankQrsReadOnly.value ? draft.value.content.bank_qrs.map((_, i) => i) : bankSlots.value))
const lockingBankQrs = ref(false)
async function setBankQrLock(locked: boolean) {
  lockingBankQrs.value = true
  try {
    const data = await invitesApi.setBankQrLock(props.event.id, locked)
    // Only the lock changes: keep the draft being edited (apply() would reset it to the saved one).
    if (invite.value) invite.value = { ...invite.value, bank_qrs_locked: data.bank_qrs_locked }
    else apply(data)
    toast(locked ? t('invite.bankLocked') : t('invite.bankUnlocked'))
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    lockingBankQrs.value = false
  }
}

// The organizer's own song for the background music (uploaded as is; the server checks it).
const SONG_MAX_BYTES = 12 * 1024 * 1024
const songInput = ref<HTMLInputElement | null>(null)
async function onSongPick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > SONG_MAX_BYTES) {
    toast(t('invite.songTooBig'), 'error')
    return
  }
  uploading.value = 'song'
  try {
    const { id, url } = await invitesApi.uploadAudio(props.event.id, file)
    images.value = { ...images.value, [String(id)]: url }
    draft.value.audio.music_file = id
    draft.value.audio.music = 'upload'
  } catch (err) {
    toast(errorMessage(err), 'error')
  } finally {
    uploading.value = null
  }
}
const musicOptions = computed(() => MUSIC.map((m) => ({ value: m, label: t(`invite.musics.${m}`) })))
const galleryInput = ref<HTMLInputElement | null>(null)
async function onGalleryPick(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? []).slice(0, MAX_GALLERY - draft.value.content.gallery.length)
  input.value = ''
  for (const file of files) await upload(file, 'gallery')
}
function moveGallery(index: number, by: number) {
  const list = [...draft.value.content.gallery]
  const to = index + by
  if (to < 0 || to >= list.length) return
  ;[list[index], list[to]] = [list[to], list[index]]
  draft.value.content.gallery = list
}
function removeGallery(index: number) {
  draft.value.content.gallery = draft.value.content.gallery.filter((_, i) => i !== index)
}

// Options for the selects.
const fontOptions = computed(() => FONTS.map((f) => ({ value: f, label: t(`invite.fonts.${f}`) })))
const coverTitleFontOptions = computed(() =>
  (['invitation', ...COVER_TITLE_FONTS] as const).map((f) => ({
    value: f,
    label: f === 'default' ? t('invite.coverTitleDefaultFont') : f === 'invitation' ? t('invite.coverTitleInvitationFont') : t(`invite.fonts.${f}`),
  })),
)
const cardOptions = computed(() => CARD_STYLES.map((s) => ({ value: s, label: t(`invite.cards.${s}`) })))
const ornateStyleOptions = computed(() => ORNATE_STYLES.map((s) => ({ value: s, label: t(`invite.ornateStyles.${s}`) })))
// The frame style's own tones (Floral and Party: Plain / Colorful; Gala and Khmer traditional: Classic / Premium). A tone saved for
// another style shows (and draws) as the style's first, its default.
// The Custom design: the style's gold tones (not Colorful, whose pictures are the style's own), and
// Original colors (the drawings as they are).
const styleTones = computed(() => {
  const tones = STYLE_TONES[draft.value.design.ornate_style] ?? []
  return draft.value.design.ornate_variant === 'custom' ? [...tones.filter((v) => v !== 'colorful'), 'original' as const] : tones
})
const ornateToneOptions = computed(() => styleTones.value.map((v) => ({ value: v, label: t(`invite.ornateTones.${v}`) })))
const ornateTone = computed({
  get: () => (styleTones.value.includes(draft.value.design.ornate_tone) ? draft.value.design.ornate_tone : styleTones.value[0]),
  set: (tone) => { if (tone) draft.value.design.ornate_tone = tone },
})
// Picking another style (or leaving Custom) starts it on its default tone when the current one isn't among its tones.
watch(() => [draft.value.design.ornate_style, draft.value.design.ornate_variant], () => {
  const tones = styleTones.value
  if (tones.length && !tones.includes(draft.value.design.ornate_tone)) draft.value.design.ornate_tone = tones[0]
})
const ornateVariantOptions = computed(() =>
  ORNATE_VARIANTS.map((v) => ({
    value: v,
    label: v === 'custom' ? t('invite.custom.design') : t(`invite.ornateVariants.${draft.value.design.ornate_style}.${v}`),
  })),
)
const routeOptions = computed(() => ROUTE_STYLES.map((s) => ({ value: s, label: t(`invite.routes.${s}`) })))
// The opening styles, and (with an intro) "None": the cover's words on the intro's frame (animation.cover_blend,
// kept apart from the style, so an older version plays the style instead).
const openingOptions = computed(() =>
  [...(hasIntro.value ? (['none'] as const) : []), ...OPENING_STYLES].map((s) => ({ value: s, label: t(`invite.openings.${s}`) })),
)
const coverBlends = computed(() => draft.value.animation.cover_blend && hasIntro.value)
const openingStyle = computed({
  get: (): OpeningStyle | 'none' => (coverBlends.value ? 'none' : draft.value.animation.style),
  set: (value: OpeningStyle | 'none') => {
    draft.value.animation.cover_blend = value === 'none'
    if (value !== 'none') draft.value.animation.style = value
  },
})
// The intro animation: none, or one of the library's (by id, as the select takes strings).
const introOptions = computed(() => [
  { value: 'none', label: t('invite.introNone') },
  ...Object.values(openings.value).map((o) => ({ value: String(o.id), label: o.name })),
])
const introChoice = computed({
  get: () => (draft.value.animation.intro == null ? 'none' : String(draft.value.animation.intro)),
  set: (value: string) => (draft.value.animation.intro = value === 'none' ? null : Number(value)),
})
const hasIntro = computed(() => draft.value.animation.intro != null)
// With both an intro and a cover, which comes first (animation.cover_first): swapped by the button between their
// panels, which swap places too; the preview plays again in the new order.
const canSwapOpening = computed(() => hasIntro.value && draft.value.animation.enabled)
function swapOpening() {
  draft.value.animation.cover_first = !draft.value.animation.cover_first
  void nextTick(replaySide)
}
// Guests can switch languages, or the cover and the opened invitation are each locked to one
// (animation.cover_language_lock, content.language_lock; the select can't hold "").
const lockSelect = (get: () => '' | InviteLanguage, set: (lock: '' | InviteLanguage) => void) =>
  computed({ get: () => get() || 'both', set: (value: string) => set(value === 'both' ? '' : (value as InviteLanguage)) })
const coverLanguageLock = lockSelect(
  () => draft.value.animation.cover_language_lock,
  (lock) => (draft.value.animation.cover_language_lock = lock),
)
const contentLanguageLock = lockSelect(
  () => draft.value.content.language_lock,
  (lock) => (draft.value.content.language_lock = lock),
)
// The opened invitation locked: its words are written in that language, as the preview (open) shows it.
watch(
  () => draft.value.content.language_lock,
  (lock) => {
    if (lock) editLang.value = lock
  },
)
const languageLockOptions = computed(() => ['both', 'en', 'km'].map((value) => ({ value, label: t(`invite.languageLocks.${value}`) })))
// The cover's lines, each moved up or down on its own, in the cover's language (animation.cover_<line>_y_km / _en).
const COVER_LINES = ['title', 'names', 'guest', 'hint'] as const
const coverLineKey = (line: (typeof COVER_LINES)[number]) => `cover_${line}_y_${coverLang.value}` as const
function resetCoverLines() {
  for (const line of COVER_LINES) draft.value.animation[coverLineKey(line)] = 0
}
// The cover description's place, width, size (pixels), line height and font, in the cover's language (each has its own).
const COVER_DESC = { at: 62, width: 80, px: 15, line: null, font: 'default' } as const
type CoverDescPart = keyof typeof COVER_DESC
const coverDescKey = <P extends CoverDescPart>(part: P) => `cover_desc_${part}_${coverLang.value}` as `cover_desc_${P}_${InviteLanguage}`
const coverDescMoved = computed(() => (Object.keys(COVER_DESC) as CoverDescPart[]).some((p) => draft.value.animation[coverDescKey(p)] !== COVER_DESC[p]))
function resetCoverDesc() {
  const anim = draft.value.animation as unknown as Record<string, unknown>
  for (const part of Object.keys(COVER_DESC) as CoverDescPart[]) anim[coverDescKey(part)] = COVER_DESC[part]
}
// Its line height: the usual (null: 185 % in Khmer, 155 % in English), or one of these.
const coverDescLineOptions = computed(() => [
  { value: null, label: t('invite.coverDescLineUsual') },
  ...[100, 120, 140, 160, 180, 200, 225, 250].map((n) => ({ value: n, label: (n / 100).toFixed(n % 10 ? 2 : 1) })),
])
const coverDescFontOptions = computed(() =>
  COVER_DESC_FONTS.map((f) => ({
    value: f,
    label: f === 'default' ? t('invite.coverDescDefaultFont') : f === 'invitation' ? t('invite.coverDescInvitationFont') : t(`invite.fonts.${f}`),
  })),
)
const revealOptions = computed(() => REVEAL_EFFECTS.map((e) => ({ value: e, label: t(`invite.reveals.${e}`) })))
// The particles' colour shown in the picker: the organizer's, else the invitation's accent colour.
const particleColorShown = computed({
  get: () => draft.value.animation.particle_color || draft.value.design.accent,
  set: (value: string) => (draft.value.animation.particle_color = value),
})
// The end-scene card's colour shown in the picker: the organizer's, else the invitation's background colour.
// The cover's own accent and text colours, shown as what the cover uses while left at the default.
const coverAccentShown = computed({
  get: () => draft.value.animation.cover_accent || draft.value.design.accent,
  set: (value: string) => (draft.value.animation.cover_accent = value),
})
const coverTextShown = computed({
  get: () => draft.value.animation.cover_text_color || contrastOn(draft.value.animation.cover_color),
  set: (value: string) => (draft.value.animation.cover_text_color = value),
})
const cardColorShown = computed({
  get: () => draft.value.animation.card_color || draft.value.design.background,
  set: (value: string) => (draft.value.animation.card_color = value),
})
const emblemOptions = computed(() => EMBLEMS.map((s) => ({ value: s, label: t(`invite.emblems.${s}`) })))
const languageOptions = computed(() => LANGUAGES.map((l) => ({ value: l, label: t(`invite.languages.${l}`) })))
// What a blank greeting or title shows, as the placeholder.
const defaults = computed(() => inviteLabels(editLang.value, draft.value.template))
// A birthday (one honoree and a milestone line) or a party (its title and a subtitle) instead of a couple:
// their own field labels, under invite.birthday / invite.party.
const birthday = computed(() => draft.value.template !== 'classic')
const own = (key: string) => t(`invite.${draft.value.template}.${key}`)

// The words are written per language. Fields left blank show the other language's words (which guests
// then see too) as their placeholder.
const editLang = ref<InviteLanguage>('km')
const otherLang = computed<InviteLanguage>(() => (editLang.value === 'km' ? 'en' : 'km'))
const words = computed(() => draft.value.content.text[editLang.value])
// The cover's words, heading size and font: in the language being written (the cover panel's tabs, the same as
// Content's), or the one the cover is locked to (its tabs then hidden).
const coverLang = computed<InviteLanguage>(() => draft.value.animation.cover_language_lock || editLang.value)
const coverWords = computed(() => draft.value.content.text[coverLang.value])
const coverDefaults = computed(() => inviteLabels(coverLang.value, draft.value.template))
// The cover heading's font in the cover's language: "invitation" for the invitation's own
// (design.cover_title_follow_km / _en), else design.cover_title_font_km / _en.
const coverTitleFont = computed({
  get: (): CoverTitleFont | 'invitation' => {
    const design = draft.value.design
    if (coverLang.value === 'km' ? design.cover_title_follow_km : design.cover_title_follow_en) return 'invitation'
    return coverLang.value === 'km' ? design.cover_title_font_km : design.cover_title_font_en
  },
  set: (f: CoverTitleFont | 'invitation') => {
    const design = draft.value.design
    const follow = f === 'invitation'
    if (coverLang.value === 'km') {
      design.cover_title_follow_km = follow
      if (!follow) design.cover_title_font_km = f
    } else {
      design.cover_title_follow_en = follow
      if (!follow) design.cover_title_font_en = f
    }
  },
})
// The cover heading's size in the cover's language (design.cover_title_size_km / _en).
// The names' and the guest name's sizes on the cover, in the cover's language (each has its own).
const coverNamesSize = computed({
  get: () => draft.value.design[`cover_names_size_${coverLang.value}`],
  set: (n: number) => (draft.value.design[`cover_names_size_${coverLang.value}`] = n),
})
const guestNameSize = computed({
  get: () => draft.value.animation[`cover_guest_name_size_${coverLang.value}`],
  set: (n: number) => (draft.value.animation[`cover_guest_name_size_${coverLang.value}`] = n),
})
const coverTitleSize = computed({
  get: () => (coverLang.value === 'km' ? draft.value.design.cover_title_size_km : draft.value.design.cover_title_size_en),
  set: (n: number) => {
    if (coverLang.value === 'km') draft.value.design.cover_title_size_km = n
    else draft.value.design.cover_title_size_en = n
  },
})
const otherWords = computed(() => draft.value.content.text[otherLang.value])

// The programme: parts of the day (each with its place and map) and their moments. Add, reorder, remove.
function moved<T>(list: T[], index: number, by: number): T[] {
  const copy = [...list]
  const to = index + by
  if (to < 0 || to >= copy.length) return copy
  ;[copy[index], copy[to]] = [copy[to], copy[index]]
  return copy
}
function addPart() {
  const parts = draft.value.content.timeline
  const part = newPart()
  part.date = parts[parts.length - 1]?.date ?? '' // often the same day as the part before
  parts.push(part)
}
function movePart(index: number, by: number) {
  draft.value.content.timeline = moved(draft.value.content.timeline, index, by)
}
function removePart(index: number) {
  draft.value.content.timeline = draft.value.content.timeline.filter((_, i) => i !== index)
}
function addMoment(part: ProgrammePart) {
  part.items.push(newMoment())
}
function moveMoment(part: ProgrammePart, index: number, by: number) {
  part.items = moved(part.items, index, by)
}
function removeMoment(part: ProgrammePart, index: number) {
  part.items = part.items.filter((_, i) => i !== index)
}

// Live preview beside the settings, and the full-screen Preview.
const sideDevice = ref<PreviewDevice>('phone')
const sideView = ref<InstanceType<typeof InvitationView> | null>(null)
const previewOpen = ref(false)
const previewDevice = ref<PreviewDevice>(window.matchMedia('(max-width: 899px)').matches ? 'phone' : 'desktop')
const previewKey = ref(0)
function openPreview() {
  previewKey.value++ // start again from the cover
  previewOpen.value = true
}
const devices: { value: PreviewDevice; icon: 'phone' | 'tablet' | 'monitor' }[] = [
  { value: 'phone', icon: 'phone' },
  { value: 'tablet', icon: 'tablet' },
  { value: 'desktop', icon: 'monitor' },
]
const host = location.host
const eventFacts = computed(() => ({ date: props.event.date, venue: props.event.venue }))

// Leaving with unsaved changes asks first (in the app and when closing the tab).
onBeforeRouteLeave(async () => (dirty.value ? await confirmDialog({ message: t('invite.leaveConfirm'), confirmText: t('invite.leave'), danger: true }) : true))
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (dirty.value) e.preventDefault()
}
window.addEventListener('beforeunload', onBeforeUnload)
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))

function replaySide() {
  sideView.value?.replay()
}
</script>

<template>
  <div class="designer">
    <div v-if="loadError" class="banner banner-danger">{{ loadError }}</div>
    <AppSkeleton v-else-if="loading" variant="page" />

    <template v-else>
      <!-- Toolbar -->
      <div class="toolbar card">
        <div class="row toolbar-row">
          <div class="toolbar-title">
            <strong>{{ t('invite.title') }}</strong>
            <span class="badge" :class="status.cls">{{ status.label }}</span>
          </div>
          <span class="spacer" />
          <button type="button" :disabled="saving || !dirty" @click="save()">
            <AppIcon name="check" :size="16" />{{ saving ? t('invite.saving') : t('invite.saveDraft') }}
          </button>
          <button type="button" @click="openPreview"><AppIcon name="eye" :size="16" />{{ t('invite.preview') }}</button>
          <button
            type="button"
            class="btn-primary"
            :disabled="publishing || saving || (published && !dirty && !invite?.has_changes)"
            @click="publish"
          >
            <AppIcon name="globe" :size="16" />{{ publishing ? t('invite.publishing') : published ? t('invite.republish') : t('invite.publish') }}
          </button>
        </div>
        <div v-if="published" class="published row">
          <AppIcon name="globe" :size="16" />
          <input class="url" :value="publicUrl" readonly :aria-label="t('invite.publicLink')" @focus="($event.target as HTMLInputElement).select()" />
          <AppTooltip :text="t('invite.copyLink')">
            <button type="button" class="btn-small" @click="copyLink"><AppIcon name="copy" :size="14" />{{ t('invite.copy') }}</button>
          </AppTooltip>
          <a class="btn btn-small" :href="publicUrl" target="_blank" rel="noopener"><AppIcon name="external" :size="14" />{{ t('invite.open') }}</a>
          <button type="button" class="btn-small btn-danger" @click="unpublish">{{ t('invite.unpublish') }}</button>
        </div>
        <p v-else class="muted small">{{ t('invite.notPublishedHint') }}</p>
      </div>

      <div class="workspace">
        <!-- Settings -->
        <div class="panel stack">
          <details class="section card" open>
            <summary><AppIcon name="gift" :size="16" />{{ t('invite.opening') }}</summary>
            <div class="stack">
              <!-- The intro animation and the cover, each in its own dark panel, in the order they play (the button
                   between them swaps it: animation.cover_first). -->
              <div class="opening-order" :class="{ 'cover-first': draft.animation.cover_first && canSwapOpening }">
              <!-- The intro animation from the library: before the cover (or the invitation), or after it. -->
              <div class="opening-panel intro-panel theme-dark stack">
              <label>{{ t('invite.introAnimation') }} <AppSelect v-model="introChoice" icon="film" :options="introOptions" /></label>
              <template v-if="hasIntro">
                <p class="muted small">{{ t(draft.animation.cover_first && canSwapOpening ? 'invite.introHintAfterCover' : 'invite.introHint') }}</p>
                <!-- The see-through card on its end scene. -->
                  <label>
                    {{ t('invite.cardBlur', { n: draft.animation.card_blur }) }}
                    <input v-model.number="draft.animation.card_blur" type="range" min="0" max="20" step="1" class="volume" />
                  </label>
                  <label class="color">
                    {{ t('invite.cardColor') }}
                    <span class="row">
                      <input v-model="cardColorShown" type="color" />
                      <input v-model.lazy="cardColorShown" class="hex" maxlength="7" />
                      <button v-if="draft.animation.card_color" type="button" class="btn-small" @click="draft.animation.card_color = ''">{{ t('invite.particleColorDefault') }}</button>
                    </span>
                  </label>
                  <label>
                    {{ t('invite.cardOpacity', { n: draft.animation.card_opacity }) }}
                    <input v-model.number="draft.animation.card_opacity" type="range" min="0" max="90" step="2" class="volume" />
                  </label>
              </template>
              </div>
              <div class="order-swap">
                <button type="button" class="btn-icon order-btn" :disabled="!canSwapOpening" :aria-label="t('invite.openingOrderSwap')" :title="t('invite.openingOrderSwap')" @click="swapOpening">
                  <AppIcon name="swap" :size="18" />
                </button>
                <span class="muted small">{{ !canSwapOpening ? t('invite.openingOrderNeedsBoth') : draft.animation.cover_first ? t('invite.openingOrderCoverFirst') : t('invite.openingOrderIntroFirst') }}</span>
              </div>
              <!-- The drawn cover that opens, and everything on it. -->
              <div class="opening-panel cover-panel theme-dark stack">
              <label class="check"><input v-model="draft.animation.enabled" type="checkbox" />{{ t('invite.openingOn') }}</label>
              <template v-if="draft.animation.enabled">
                <!-- The cover in both languages (guests switch), or locked to one (the opened invitation has its own). -->
                <label>{{ t('invite.coverLanguageLock') }} <AppSelect v-model="coverLanguageLock" icon="globe" :options="languageLockOptions" /></label>
                <p v-if="draft.animation.cover_language_lock" class="muted small">{{ t('invite.coverLanguageLockHint') }}</p>
                <!-- The cover's words, heading size and font are written per language: these tabs are Content's (the
                     preview follows them); hidden while the cover is locked to one language, which they then are in. -->
                <div v-if="!draft.animation.cover_language_lock" class="tabs lang-tabs" role="tablist" :aria-label="t('invite.writingIn')">
                  <button
                    v-for="l in LANGUAGES"
                    :key="l"
                    type="button"
                    role="tab"
                    :aria-selected="editLang === l"
                    :class="{ active: editLang === l }"
                    @click="editLang = l"
                  >
                    {{ t(`invite.languages.${l}`) }}
                  </button>
                </div>
                <!-- The heading at the top of the closed cover: its words and font, in the cover's language. -->
                <label>{{ t('invite.coverTitle') }} <AppInputIcon icon="edit"><input v-model="coverWords.cover_title" maxlength="80" :placeholder="coverDefaults.invitation" /></AppInputIcon></label>
                <label>{{ t('invite.coverTitleFont') }} <AppSelect v-model="coverTitleFont" icon="type" :options="coverTitleFontOptions" /></label>
                <!-- A description on the cover, written with formatting, then where it sits and how wide (in the cover's language). -->
                <div class="field">
                  <span>{{ t('invite.coverDescription') }}</span>
                  <CoverTextEditor
                    v-model="coverWords.cover_description"
                    v-model:size="draft.animation[coverDescKey('px')]"
                    :ink="coverTextShown"
                    :gold="coverAccentShown"
                    :placeholder="t('invite.coverDescriptionPlaceholder')"
                  >
                    <div class="desc-tools">
                    <label class="slider" :title="t('invite.coverDescAt', { n: draft.animation[coverDescKey('at')] })">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" /></svg>
                      <input v-model.number="draft.animation[coverDescKey('at')]" type="range" min="0" max="100" step="1" :aria-label="t('invite.coverDescAt', { n: draft.animation[coverDescKey('at')] })" />
                      {{ draft.animation[coverDescKey('at')] }}%
                    </label>
                    <label class="slider" :title="t('invite.coverDescWidth', { n: draft.animation[coverDescKey('width')] })">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" /></svg>
                      <input v-model.number="draft.animation[coverDescKey('width')]" type="range" min="30" max="100" step="1" :aria-label="t('invite.coverDescWidth', { n: draft.animation[coverDescKey('width')] })" />
                      {{ draft.animation[coverDescKey('width')] }}%
                    </label>
                    <label class="slider" :title="t('invite.coverDescLine')">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h11M10 12h11M10 18h11M5 4v16M3 6l2-2 2 2M3 18l2 2 2-2" /></svg>
                      <select v-model="draft.animation[coverDescKey('line')]" :aria-label="t('invite.coverDescLine')">
                        <option v-for="o in coverDescLineOptions" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
                      </select>
                    </label>
                    <select v-model="draft.animation[coverDescKey('font')]" :aria-label="t('invite.coverDescFont')" :title="t('invite.coverDescFont')">
                      <option v-for="o in coverDescFontOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
                    </select>
                    <button v-if="coverDescMoved" type="button" :aria-label="t('invite.coverDescReset')" :title="t('invite.coverDescReset')" @click="resetCoverDesc">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" /></svg>
                    </button>
                    </div>
                  </CoverTextEditor>
                </div>
                <label>{{ t('invite.openingStyle') }} <AppSelect v-model="openingStyle" icon="mail" :options="openingOptions" /></label>
                <p v-if="coverBlends" class="muted small">{{ t('invite.openingNoneHint') }}</p>
                <label class="color">
                  {{ t('invite.coverColor') }}
                  <span class="row"><input v-model="draft.animation.cover_color" type="color" /><input v-model.lazy="draft.animation.cover_color" class="hex" maxlength="7" /></span>
                </label>
                <!-- The cover's own text and accent colours, apart from Appearance's (Default: as before). -->
                <label class="color">
                  {{ t('invite.coverTextColor') }}
                  <span class="row">
                    <input v-model="coverTextShown" type="color" />
                    <input v-model.lazy="coverTextShown" class="hex" maxlength="7" />
                    <button v-if="draft.animation.cover_text_color" type="button" class="btn-small" @click="draft.animation.cover_text_color = ''">{{ t('invite.particleColorDefault') }}</button>
                  </span>
                </label>
                <label class="color">
                  {{ t('invite.coverAccent') }}
                  <span class="row">
                    <input v-model="coverAccentShown" type="color" />
                    <input v-model.lazy="coverAccentShown" class="hex" maxlength="7" />
                    <button v-if="draft.animation.cover_accent" type="button" class="btn-small" @click="draft.animation.cover_accent = ''">{{ t('invite.particleColorDefault') }}</button>
                  </span>
                </label>
                <p class="muted small">{{ t('invite.coverColorsHint') }}</p>
                <label class="check"><input v-model="draft.animation.cover_guest" type="checkbox" />{{ t('invite.coverGuest') }}</label>
                <p v-if="draft.animation.cover_guest" class="muted small">{{ t('invite.coverGuestHint') }}</p>
                <!-- The heading's size (in the cover's language), then the names': just above the guest name's (below, with the guest lines shown). -->
                <label v-if="!draft.animation.cover_guest">
                  {{ t('invite.coverTitleSize', { n: coverTitleSize }) }}
                  <input v-model.number="coverTitleSize" type="range" min="60" max="160" step="5" class="volume" />
                </label>
                <label v-if="!draft.animation.cover_guest">
                  {{ t('invite.coverNamesSize', { n: coverNamesSize }) }}
                  <input v-model.number="coverNamesSize" type="range" min="60" max="160" step="5" class="volume" />
                </label>
                <template v-if="draft.animation.cover_guest">
                  <InviteImagePicker
                    :label="t('invite.guestCard')"
                    :url="imageUrl(draft.animation.cover_guest_card)"
                    :busy="uploading === 'guestCard'"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                    contain
                    @pick="uploadOrnament($event, 'guestCard')"
                    @clear="draft.animation.cover_guest_card = null"
                  />
                  <template v-if="draft.animation.cover_guest_card != null">
                    <label>{{ t('invite.guestCardTone') }} <AppSelect v-model="draft.animation.cover_guest_card_tone" icon="palette" :options="guestCardToneOptions" /></label>
                    <label>
                      {{ t('invite.guestCardSize', { n: draft.animation.cover_guest_card_size }) }}
                      <input v-model.number="draft.animation.cover_guest_card_size" type="range" min="40" max="100" step="5" class="volume" />
                    </label>
                    <label>
                      {{ t('invite.guestNameY', { n: draft.animation.cover_guest_name_y }) }}
                      <input v-model.number="draft.animation.cover_guest_name_y" type="range" min="-30" max="30" step="1" class="volume" />
                    </label>
                  </template>
                  <label>
                    {{ t('invite.coverTitleSize', { n: coverTitleSize }) }}
                    <input v-model.number="coverTitleSize" type="range" min="60" max="160" step="5" class="volume" />
                  </label>
                  <label>
                    {{ t('invite.coverNamesSize', { n: coverNamesSize }) }}
                    <input v-model.number="coverNamesSize" type="range" min="60" max="160" step="5" class="volume" />
                  </label>
                  <label>
                    {{ t('invite.guestNameSize', { n: guestNameSize }) }}
                    <input v-model.number="guestNameSize" type="range" min="50" max="160" step="5" class="volume" />
                  </label>
                  <p class="muted small">{{ t('invite.guestCardHint') }}</p>
                </template>
                <!-- (Not with style "None": a cover picture would hide the intro's frame.) -->
                <InviteImagePicker
                  v-if="!coverBlends"
                  :label="t('invite.coverImage')"
                  :url="imageUrl(draft.animation.cover_image)"
                  :busy="uploading === 'cover'"
                  @pick="upload($event, 'cover')"
                  @clear="draft.animation.cover_image = null"
                />
                <label v-if="!coverBlends && draft.animation.cover_image != null && draft.animation.cover_decor == null && draft.animation.cover_border" class="check">
                  <input v-model="draft.animation.cover_frame" type="checkbox" />{{ t('invite.coverFrame') }}
                </label>
                <InviteImagePicker
                  :label="t('invite.coverDecor')"
                  :url="imageUrl(draft.animation.cover_decor)"
                  :busy="uploading === 'decor'"
                  accept="image/png,image/webp"
                  contain
                  @pick="upload($event, 'decor')"
                  @clear="draft.animation.cover_decor = null"
                />
                <p class="muted small">{{ t('invite.coverDecorHint') }}</p>
                <label>{{ t('invite.emblem') }} <AppSelect v-model="draft.animation.emblem" icon="award" :options="emblemOptions" /></label>
                <InviteImagePicker
                  v-if="draft.animation.emblem === 'image'"
                  :label="t('invite.emblemImage')"
                  :url="imageUrl(draft.animation.emblem_image)"
                  :busy="uploading === 'emblem'"
                  round
                  @pick="upload($event, 'emblem')"
                  @clear="draft.animation.emblem_image = null"
                />
                <!-- The cover's border, and where each of its lines sits. -->
                <label class="check"><input v-model="draft.animation.cover_border" type="checkbox" />{{ t('invite.coverBorder') }}</label>
                <p class="muted small">{{ t('invite.coverPositionsHint') }}</p>
                <label v-for="line in COVER_LINES" :key="line">
                  {{ t(`invite.coverY.${line}`, { n: draft.animation[coverLineKey(line)] }) }}
                  <input v-model.number="draft.animation[coverLineKey(line)]" type="range" min="-50" max="50" step="1" class="volume" />
                </label>
                <button v-if="COVER_LINES.some((line) => draft.animation[coverLineKey(line)])" type="button" class="btn-small" @click="resetCoverLines">
                  {{ t('invite.coverYReset') }}
                </button>
              </template>
              </div>
              </div>
              <!-- The particles: on the cover and over the intro, then behind the open invitation. -->
              <template v-if="draft.animation.enabled || hasIntro">
                <label class="check"><input v-model="draft.animation.particles" type="checkbox" />{{ t('invite.particles') }}</label>
                <template v-if="draft.animation.particles">
                  <fieldset class="checks">
                    <legend>{{ t('invite.particleShapes') }}</legend>
                    <label v-for="shape in PARTICLE_STYLES" :key="shape" class="check">
                      <input v-model="draft.animation.particle_styles" type="checkbox" :value="shape" />{{ t(`invite.particleStyles.${shape}`) }}
                    </label>
                  </fieldset>
                  <p v-if="!draft.animation.particle_styles.length" class="muted small">{{ t('invite.particleShapesHint') }}</p>
                  <label>
                    {{ t('invite.particleAmount', { n: draft.animation.particle_amount }) }}
                    <input v-model.number="draft.animation.particle_amount" type="range" min="20" max="300" step="10" class="volume" />
                  </label>
                  <label>
                    {{ t('invite.particleSize', { n: draft.animation.particle_size }) }}
                    <input v-model.number="draft.animation.particle_size" type="range" min="50" max="300" step="10" class="volume" />
                  </label>
                  <label class="color">
                    {{ t('invite.particleColor') }}
                    <span class="row">
                      <input v-model="particleColorShown" type="color" />
                      <input v-model.lazy="particleColorShown" class="hex" maxlength="7" />
                      <button v-if="draft.animation.particle_color" type="button" class="btn-small" @click="draft.animation.particle_color = ''">{{ t('invite.particleColorDefault') }}</button>
                    </span>
                  </label>
                  <p v-if="!draft.animation.particle_color" class="muted small">{{ t('invite.particleColorHint') }}</p>
                </template>
              </template>
              <!-- How the words and pictures come in as guests scroll (with or without an opening). -->
              <label>{{ t('invite.revealEffect') }} <AppSelect v-model="draft.design.reveal_effect" icon="sparkles" :options="revealOptions" /></label>
              <label class="check"><input v-model="draft.design.reveal_sequence" type="checkbox" />{{ t('invite.revealSequence') }}</label>
            </div>
          </details>

          <!-- The functions guests use (RSVP, outfit, wishes, photo hunter): on or off, and their order. -->
          <details class="section card" open>
            <summary><AppIcon name="settings" :size="16" />{{ t('invite.functions.title') }}</summary>
            <div class="stack">
              <InviteFunctionsEditor
                v-model="draft.features"
                :event-id="event.id"
                :images="images"
                :public-url="published ? publicUrl : null"
                @uploaded="(id, url) => (images = { ...images, [String(id)]: url })"
              />
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="palette" :size="16" />{{ t('invite.appearance') }}</summary>
            <div class="stack">
              <div class="colors">
                <label class="color">
                  {{ t('invite.background') }}
                  <span class="row"><input v-model="draft.design.background" type="color" /><input v-model.lazy="draft.design.background" class="hex" maxlength="7" /></span>
                </label>
                <label class="color">
                  {{ t('invite.textColor') }}
                  <span class="row"><input v-model="draft.design.text_color" type="color" /><input v-model.lazy="draft.design.text_color" class="hex" maxlength="7" /></span>
                </label>
                <label class="color">
                  {{ t('invite.gold') }}
                  <span class="row"><input v-model="draft.design.accent" type="color" /><input v-model.lazy="draft.design.accent" class="hex" maxlength="7" /></span>
                </label>
              </div>
              <label>{{ t('invite.font') }} <AppSelect v-model="draft.design.font" icon="type" :options="fontOptions" /></label>
              <label>
                {{ t('invite.namesSize', { n: draft.design.names_size }) }}
                <input v-model.number="draft.design.names_size" type="range" min="60" max="160" step="5" class="volume" />
              </label>
              <label>{{ t('invite.cardStyle') }} <AppSelect v-model="draft.design.card_style" icon="layers" :options="cardOptions" /></label>
              <fieldset class="checks">
                <legend>{{ t('invite.decorations') }}</legend>
                <label class="check"><input v-model="draft.design.gold_border" type="checkbox" />{{ t('invite.goldBorder') }}</label>
                <label class="check"><input v-model="draft.design.gold_corners" type="checkbox" />{{ t('invite.goldCorners') }}</label>
                <label class="check"><input v-model="draft.design.gold_dividers" type="checkbox" />{{ t('invite.goldDividers') }}</label>
                <label class="check"><input v-model="draft.design.sparkles" type="checkbox" />{{ t('invite.sparkles') }}</label>
                <label class="check"><input v-model="draft.design.countdown" type="checkbox" />{{ t('invite.countdown') }}</label>
              </fieldset>
              <!-- The cover's and the ornate card's corner ornaments move with it. -->
              <label>
                {{ t('invite.ornateSpacing', { n: draft.design.ornate_spacing }) }}
                <input v-model.number="draft.design.ornate_spacing" type="range" min="-30" max="20" step="1" class="volume" />
              </label>
              <!-- The space at the top and bottom of the open invitation. -->
              <label>
                <!-- Not set: as before, growing with the screen's width; Default puts it back. -->
                <span class="row">
                  {{ draft.design.space_top_px == null ? t('invite.spaceTopAuto') : t('invite.spaceTop', { n: draft.design.space_top_px }) }}
                  <button v-if="draft.design.space_top_px != null" type="button" class="btn-small" @click="draft.design.space_top_px = null">{{ t('invite.particleColorDefault') }}</button>
                </span>
                <input :value="draft.design.space_top_px ?? 20" type="range" min="0" max="100" step="2" class="volume" @input="draft.design.space_top_px = Number(($event.target as HTMLInputElement).value)" />
              </label>
              <label>
                {{ t('invite.spaceBottom', { n: draft.design.space_bottom }) }}
                <input v-model.number="draft.design.space_bottom" type="range" min="0" max="300" step="10" class="volume" />
              </label>
              <fieldset class="checks">
                <legend>{{ t('invite.ornateFrames') }}</legend>
                <label class="full-row">{{ t('invite.ornateStyle') }} <AppSelect v-model="draft.design.ornate_style" icon="frame" :options="ornateStyleOptions" /></label>
                <!-- Design and tone side by side. -->
                <div v-if="STYLES_WITH_VARIANTS.includes(draft.design.ornate_style)" class="full-row pair">
                  <label>{{ t('invite.ornateVariant') }} <AppSelect v-model="draft.design.ornate_variant" icon="image" :options="ornateVariantOptions" /></label>
                  <label>{{ t('invite.ornateTone') }} <AppSelect v-model="ornateTone" icon="palette" :options="ornateToneOptions" /></label>
                </div>
                <!-- Custom design: the organizer's own SVG drawings; pieces left empty keep design A's. -->
                <div v-if="STYLES_WITH_VARIANTS.includes(draft.design.ornate_style) && draft.design.ornate_variant === 'custom'" class="full-row custom-ornaments">
                  <p class="muted small">{{ t('invite.custom.hint') }}</p>
                  <InviteImagePicker
                    v-for="piece in ORNAMENT_PIECES"
                    :key="piece"
                    :label="t(`invite.custom.${piece}`)"
                    :url="imageUrl(draft.design[`custom_${piece}`])"
                    :busy="uploading === `ornament-${piece}`"
                    accept="image/svg+xml,.svg,image/png,image/jpeg,image/webp"
                    contain
                    @pick="(f) => uploadOrnament(f, piece)"
                    @clear="draft.design[`custom_${piece}`] = null"
                  >
                    <!-- Which corner the picture is drawn for, beside the Corner label. -->
                    <template v-if="piece === 'corner'" #label-extra>
                      <AppSelect v-model="draft.design.custom_corner_from" :options="cornerOptions" :aria-label="t('invite.custom.cornerFrom')" bare />
                    </template>
                  </InviteImagePicker>
                  <label v-if="draft.design.custom_corner != null" class="full-row">
                    {{ t('invite.custom.cornerSize', { n: draft.design.custom_corner_size }) }}
                    <input v-model.number="draft.design.custom_corner_size" type="range" min="40" max="200" step="10" class="volume" />
                  </label>
                  <label v-if="draft.design.custom_corner != null" class="full-row">
                    {{ t('invite.custom.cornerY', { n: draft.design.custom_corner_y }) }}
                    <input v-model.number="draft.design.custom_corner_y" type="range" min="-30" max="30" step="1" class="volume" />
                  </label>
                </div>
                <label v-for="area in ORNATE_AREAS" :key="area" class="check">
                  <input v-model="draft.design.ornate_frames" type="checkbox" :value="area" />{{ birthday && area === 'names' ? own('namesArea') : t(`invite.ornateAreas.${area}`) }}
                </label>
              </fieldset>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="edit" :size="16" />{{ t('invite.content') }}</summary>
            <div class="stack">
              <!-- The words, written per language (guests switch with the language button); the tab picks which. -->
              <div class="tabs lang-tabs" role="tablist" :aria-label="t('invite.writingIn')">
                <button
                  v-for="l in LANGUAGES"
                  :key="l"
                  type="button"
                  role="tab"
                  :aria-selected="editLang === l"
                  :class="{ active: editLang === l }"
                  @click="editLang = l"
                >
                  {{ t(`invite.languages.${l}`) }}
                </button>
              </div>
              <label>{{ t('invite.language') }} <AppSelect v-model="draft.content.language" icon="globe" :options="languageOptions" /></label>
              <!-- The opened invitation in both languages (guests switch), or locked to one (the cover has its own). -->
              <label>{{ t('invite.languageLock') }} <AppSelect v-model="contentLanguageLock" icon="globe" :options="languageLockOptions" /></label>
              <p v-if="draft.content.language_lock" class="muted small">{{ t('invite.languageLockHint') }}</p>
              <div class="row two">
                <label class="grow">{{ birthday ? own('name') : t('invite.groom') }} <AppInputIcon icon="user"><input v-model="words.partner1" maxlength="80" :placeholder="otherWords.partner1" /></AppInputIcon></label>
                <label class="grow">{{ birthday ? own('milestone') : t('invite.bride') }}
                  <AppInputIcon icon="user"><input v-model="words.partner2" maxlength="80" :placeholder="otherWords.partner2 || (birthday ? own('milestonePlaceholder') : '')" /></AppInputIcon></label>
              </div>
              <!-- A big faint number behind the names on the cover and card (the same in both languages). -->
              <div class="row two">
                <label class="grow">{{ t('invite.backdropNumber') }} <AppInputIcon icon="hash"><input v-model="draft.content.backdrop_number" maxlength="4" placeholder="10" /></AppInputIcon></label>
                <label class="grow">{{ t('invite.backdropSuffix') }} <AppInputIcon icon="type"><input v-model="draft.content.backdrop_suffix" maxlength="4" placeholder="th" /></AppInputIcon></label>
              </div>
              <p class="muted small">{{ t('invite.backdropHint') }}</p>
              <label>{{ t('invite.titleField') }} <AppInputIcon icon="edit"><input v-model="words.title" maxlength="120" :placeholder="defaults.defaultTitle" /></AppInputIcon></label>
              <label>
                {{ t('invite.greeting') }}
                <textarea v-model="words.greeting" rows="3" maxlength="200" :placeholder="defaults.defaultGreeting" />
              </label>
              <label>{{ t('invite.message') }} <textarea v-model="words.message" rows="6" maxlength="2000" :placeholder="otherWords.message || defaults.defaultMessage" /></label>
              <label>{{ t('invite.thanks') }} <textarea v-model="words.thanks" rows="5" maxlength="2000" :placeholder="otherWords.thanks || defaults.defaultThanks" /></label>
              <label>{{ t('invite.apology') }} <textarea v-model="words.apology" rows="5" maxlength="2000" :placeholder="otherWords.apology || defaults.defaultApology" /></label>
              <!-- Bank QR codes for gifts, at the very bottom below the apology note. -->
              <div class="bank-edit">
                <span class="picker-label">{{ t('invite.bankQrs') }}</span>
                <label v-if="canManageBankQrs" class="check">
                  <input type="checkbox" :checked="bankQrsLocked" :disabled="lockingBankQrs" @change="setBankQrLock(($event.target as HTMLInputElement).checked)" />
                  <AppIcon name="shield" :size="14" />{{ t('invite.bankLock') }}
                </label>
                <p v-if="canManageBankQrs" class="muted small">{{ t('invite.bankLockHint') }}</p>
                <p v-else-if="bankQrsReadOnly" class="muted small"><AppIcon name="shield" :size="14" /> {{ t('invite.bankLockedByOwner') }}</p>
                <div v-for="slot in shownBankSlots" :key="slot" class="bank-slot">
                  <InviteImagePicker
                    :label="t('invite.bankQrN', { n: slot + 1 })"
                    :url="bankQrUrl(draft.content.bank_qrs[slot])"
                    :disabled="bankQrsReadOnly"
                    :busy="uploading === `bank${slot}`"
                    @pick="upload($event, slot === 0 ? 'bank0' : 'bank1')"
                    @clear="removeBankQr(slot)"
                  />
                  <AppInputIcon v-if="draft.content.bank_qrs[slot]" icon="gift">
                    <input
                      v-model="draft.content.bank_qrs[slot].label"
                      maxlength="80"
                      :disabled="bankQrsReadOnly"
                      :aria-label="t('invite.bankLabel')"
                      :placeholder="t('invite.bankLabelPlaceholder')"
                    />
                  </AppInputIcon>
                  <p v-if="bankAccount(draft.content.bank_qrs[slot])" class="small bank-account">
                    <AppIcon name="shield" :size="14" /> {{ t('invite.bankAccount', { name: bankAccount(draft.content.bank_qrs[slot]) }) }}
                  </p>
                  <p v-else-if="isLegacyBankQr(draft.content.bank_qrs[slot])" class="small bank-legacy" role="note">
                    <AppIcon name="info" :size="14" /> {{ t('invite.bankLegacy') }}
                  </p>
                </div>
              </div>
              <InviteImagePicker
                :label="birthday ? own('heroPhoto') : t('invite.heroPhoto')"
                :url="imageUrl(draft.content.hero_photo)"
                :busy="uploading === 'hero'"
                @pick="upload($event, 'hero')"
                @clear="draft.content.hero_photo = null"
              />
              <!-- Which part of the main photo shows in its arch. -->
              <div v-if="draft.content.hero_photo != null" class="photo-position">
                <label>
                  {{ t('invite.heroX', { n: draft.design.hero_x }) }}
                  <input v-model.number="draft.design.hero_x" type="range" min="0" max="100" step="1" class="volume" />
                </label>
                <label>
                  {{ t('invite.heroY', { n: draft.design.hero_y }) }}
                  <input v-model.number="draft.design.hero_y" type="range" min="0" max="100" step="1" class="volume" />
                </label>
              </div>
              <div class="gallery-edit">
                <span class="picker-label">{{ t('invite.gallery', { n: draft.content.gallery.length, max: MAX_GALLERY }) }}</span>
                <div class="thumbs">
                  <div v-for="(id, i) in draft.content.gallery" :key="id" class="thumb-item">
                    <img :src="imageUrl(id) ?? ''" alt="" />
                    <div class="thumb-actions">
                      <button type="button" class="btn-icon" :aria-label="t('invite.moveLeft')" :disabled="i === 0" @click="moveGallery(i, -1)"><AppIcon name="chevron-left" :size="14" /></button>
                      <button type="button" class="btn-icon" :aria-label="t('common.remove')" @click="removeGallery(i)"><AppIcon name="x" :size="14" /></button>
                      <button type="button" class="btn-icon" :aria-label="t('invite.moveRight')" :disabled="i === draft.content.gallery.length - 1" @click="moveGallery(i, 1)"><AppIcon name="chevron-right" :size="14" /></button>
                    </div>
                  </div>
                  <button
                    v-if="draft.content.gallery.length < MAX_GALLERY"
                    type="button"
                    class="thumb-add"
                    :disabled="uploading === 'gallery'"
                    @click="galleryInput?.click()"
                  >
                    <AppIcon name="plus" />{{ uploading === 'gallery' ? t('invite.uploading') : t('invite.addPhotos') }}
                  </button>
                </div>
                <input ref="galleryInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden @change="onGalleryPick" />
              </div>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="calendar" :size="16" />{{ t('invite.programme') }}</summary>
            <div class="stack">
              <div class="tabs lang-tabs" role="tablist" :aria-label="t('invite.writingIn')">
                <button
                  v-for="l in LANGUAGES"
                  :key="l"
                  type="button"
                  role="tab"
                  :aria-selected="editLang === l"
                  :class="{ active: editLang === l }"
                  @click="editLang = l"
                >
                  {{ t(`invite.languages.${l}`) }}
                </button>
              </div>
              <label>{{ t('invite.routeStyle') }} <AppSelect v-model="draft.design.route_style" icon="route" :options="routeOptions" /></label>
              <p v-if="!draft.content.timeline.length" class="muted small">{{ birthday ? own('programmeEmpty') : t('invite.programmeEmpty') }}</p>
              <!-- A part of the day (e.g. Morning): its place and map, then its moments. -->
              <div v-for="(part, p) in draft.content.timeline" :key="p" class="part-edit">
                <div class="row part-head">
                  <strong>{{ part.text[editLang].title || part.text[otherLang].title || t('invite.partN', { n: p + 1 }) }}</strong>
                  <span class="spacer" />
                  <button type="button" class="btn-icon" :aria-label="t('invite.moveUp')" :disabled="p === 0" @click="movePart(p, -1)"><AppIcon name="chevron-up" :size="16" /></button>
                  <button type="button" class="btn-icon" :aria-label="t('invite.moveDown')" :disabled="p === draft.content.timeline.length - 1" @click="movePart(p, 1)"><AppIcon name="chevron-down" :size="16" /></button>
                  <button type="button" class="btn-icon danger" :aria-label="t('invite.removePart')" @click="removePart(p)"><AppIcon name="trash" :size="16" /></button>
                </div>
                <div class="row two">
                  <label class="grow">
                    {{ t('invite.partTitle') }}
                    <AppInputIcon icon="edit"><input v-model="part.text[editLang].title" maxlength="120" :placeholder="part.text[otherLang].title || t('invite.partTitlePlaceholder')" /></AppInputIcon>
                  </label>
                  <label class="grow">{{ t('invite.momentDate') }} <AppDatePicker v-model="part.date" /></label>
                </div>
                <label>{{ t('invite.momentPlace') }} <AppInputIcon icon="building"><input v-model="part.text[editLang].place" maxlength="200" :placeholder="part.text[otherLang].place" /></AppInputIcon></label>
                <label>{{ t('invite.address') }} <AppInputIcon icon="map-pin"><input v-model="part.text[editLang].address" maxlength="300" :placeholder="part.text[otherLang].address" /></AppInputIcon></label>
                <label>
                  {{ t('invite.mapsUrl') }}
                  <AppInputIcon icon="link"><input v-model.trim="part.maps_url" type="url" inputmode="url" placeholder="https://maps.app.goo.gl/…" /></AppInputIcon>
                  <span class="field-error" v-if="fieldErrors[`content.timeline.${p}.maps_url`]">{{ fieldErrors[`content.timeline.${p}.maps_url`] }}</span>
                  <span v-else class="muted small">{{ t('invite.partMapHint') }}</span>
                </label>

                <span class="picker-label">{{ t('invite.moments') }}</span>
                <ol class="moments-edit">
                  <li v-for="(moment, i) in part.items" :key="i" class="moment-edit">
                    <span class="moment-n">{{ i + 1 }}</span>
                    <input v-model="moment.time" type="time" class="moment-time" :aria-label="t('invite.time')" />
                    <input
                      v-model="moment.text[editLang].title"
                      maxlength="160"
                      class="moment-what"
                      :aria-label="t('invite.momentTitle')"
                      :placeholder="moment.text[otherLang].title || t('invite.momentTitlePlaceholder')"
                    />
                    <span class="moment-actions">
                      <button type="button" class="btn-icon" :aria-label="t('invite.moveUp')" :disabled="i === 0" @click="moveMoment(part, i, -1)"><AppIcon name="chevron-up" :size="14" /></button>
                      <button type="button" class="btn-icon" :aria-label="t('invite.moveDown')" :disabled="i === part.items.length - 1" @click="moveMoment(part, i, 1)"><AppIcon name="chevron-down" :size="14" /></button>
                      <button type="button" class="btn-icon danger" :aria-label="t('common.remove')" @click="removeMoment(part, i)"><AppIcon name="x" :size="14" /></button>
                    </span>
                  </li>
                </ol>
                <button v-if="part.items.length < MAX_MOMENTS" type="button" class="btn-small add-moment" @click="addMoment(part)">
                  <AppIcon name="plus" :size="14" />{{ t('invite.addMoment') }}
                </button>
              </div>
              <button v-if="draft.content.timeline.length < MAX_PARTS" type="button" class="add-part" @click="addPart">
                <AppIcon name="plus" :size="16" />{{ t('invite.addPart') }}
              </button>
            </div>
          </details>

          <details class="section card" open>
            <summary><AppIcon name="music" :size="16" />{{ t('invite.sound') }}</summary>
            <div class="stack">
              <label>{{ t('invite.music') }} <AppSelect v-model="draft.audio.music" icon="music" :options="musicOptions" /></label>
              <div v-if="draft.audio.music === 'upload'" class="song">
                <audio v-if="imageUrl(draft.audio.music_file)" :src="imageUrl(draft.audio.music_file)!" controls preload="none" class="song-player" />
                <p v-else class="muted small">{{ t('invite.noSong') }}</p>
                <button type="button" class="btn-small" :disabled="uploading === 'song'" @click="songInput?.click()">
                  <AppIcon name="music" :size="14" />{{ uploading === 'song' ? t('invite.uploading') : imageUrl(draft.audio.music_file) ? t('invite.changeSong') : t('invite.uploadSong') }}
                </button>
                <span class="muted small">{{ t('invite.songHint') }}</span>
                <input ref="songInput" type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav" hidden @change="onSongPick" />
              </div>
              <label v-if="draft.audio.music !== 'none'">
                {{ t('invite.volume', { n: draft.audio.volume }) }}
                <input v-model.number="draft.audio.volume" type="range" min="0" max="100" step="5" class="volume" />
              </label>
              <label class="check"><input v-model="draft.audio.open_sound" type="checkbox" />{{ t('invite.openSound') }}</label>
              <p class="muted small">{{ t('invite.soundHint') }}</p>
            </div>
          </details>

          <details class="section card">
            <summary><AppIcon name="globe" :size="16" />{{ t('invite.link') }}</summary>
            <div class="stack">
              <label>
                {{ t('invite.slug') }}
                <span class="slug-row"><span class="muted small prefix">{{ `${host}/e-invite/` }}</span><input v-model.trim="slug" maxlength="60" :placeholder="t('invite.slugPlaceholder')" /></span>
                <span class="field-error" v-if="fieldErrors.slug">{{ fieldErrors.slug }}</span>
                <span v-else class="muted small">{{ t('invite.slugHint') }}</span>
              </label>
            </div>
          </details>
        </div>

        <!-- Live preview -->
        <div class="preview card">
          <div class="row preview-bar">
            <strong class="small">{{ t('invite.livePreview') }}</strong>
            <span class="spacer" />
            <div class="segmented" role="group" :aria-label="t('invite.device')">
              <AppTooltip v-for="d in devices" :key="d.value" :text="t(`invite.devices.${d.value}`)">
                <button type="button" class="btn-icon" :class="{ active: sideDevice === d.value }" :aria-label="t(`invite.devices.${d.value}`)" :aria-pressed="sideDevice === d.value" @click="sideDevice = d.value">
                  <AppIcon :name="d.icon" :size="16" />
                </button>
              </AppTooltip>
            </div>
            <AppTooltip :text="t('invite.replay')">
              <button type="button" class="btn-icon" :aria-label="t('invite.replay')" :disabled="!draft.animation.enabled && !hasIntro" @click="replaySide"><AppIcon name="replay" :size="16" /></button>
            </AppTooltip>
          </div>
          <div class="preview-area">
            <InvitePreviewFrame :device="sideDevice">
              <InvitationView ref="sideView" :config="draft" :images="images" :bank-qr-files="bankQrFiles" :ornaments="ornaments" :openings="openings" :event="eventFacts" :language="editLang" start-open />
            </InvitePreviewFrame>
          </div>
        </div>
      </div>
    </template>

    <AppDialog v-model:open="previewOpen" :title="t('invite.previewTitle')" size="full">
      <div class="preview-dialog">
        <div class="row preview-bar">
          <span class="muted small">{{ t('invite.previewHint') }}</span>
          <span class="spacer" />
          <div class="segmented" role="group" :aria-label="t('invite.device')">
            <button
              v-for="d in devices"
              :key="d.value"
              type="button"
              class="btn-small"
              :class="{ active: previewDevice === d.value }"
              :aria-pressed="previewDevice === d.value"
              @click="previewDevice = d.value"
            >
              <AppIcon :name="d.icon" :size="14" /><span class="device-label">{{ t(`invite.devices.${d.value}`) }}</span>
            </button>
          </div>
          <button type="button" class="btn-small" @click="previewKey++"><AppIcon name="replay" :size="14" />{{ t('invite.replay') }}</button>
        </div>
        <div class="preview-stage">
          <InvitePreviewFrame :device="previewDevice">
            <InvitationView :key="previewKey" :config="draft" :images="images" :bank-qr-files="bankQrFiles" :ornaments="ornaments" :openings="openings" :event="eventFacts" />
          </InvitePreviewFrame>
        </div>
      </div>
    </AppDialog>
  </div>
</template>

<style scoped>
.designer { display: flex; flex-direction: column; gap: 12px; }
.toolbar { display: flex; flex-direction: column; gap: 10px; position: sticky; top: var(--header-height, 0); z-index: 4; }
.toolbar-row { flex-wrap: wrap; gap: 8px; }
.toolbar-row button, .published .btn-small, .published a { display: inline-flex; align-items: center; gap: 6px; }
.toolbar-title { display: flex; align-items: center; gap: 8px; }
.published { gap: 8px; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid var(--c-border); color: var(--c-muted); }
.url { flex: 1 1 240px; min-width: 0; font-family: ui-monospace, monospace; font-size: 0.85rem; }
.published a { text-decoration: none; }

.workspace { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); align-items: start; }
@media (min-width: 1000px) {
  .workspace { grid-template-columns: minmax(320px, 400px) minmax(0, 1fr); }
  .preview { position: sticky; top: calc(var(--header-height, 0px) + 150px); }
}
.panel { gap: 12px; }
.section { padding: 0; }
.section summary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 16px;
  cursor: pointer;
  font-weight: 600;
  list-style: none;
}
.section summary::-webkit-details-marker { display: none; }
.section summary::after { content: '▾'; margin-left: auto; color: var(--c-muted); transition: transform 0.2s; }
.section:not([open]) summary::after { transform: rotate(-90deg); }
.section > .stack { padding: 0 16px 16px; }
/* The intro animation and the cover that opens: each in its own dark panel (the dark theme's colors, style.css). */
.opening-panel { padding: 14px; border-radius: var(--radius-md); border: 1px solid var(--c-border); }
/* The two panels in the order they play, the swap button between them. */
.opening-order { display: flex; flex-direction: column; gap: 8px; }
.opening-order.cover-first .cover-panel { order: 1; }
.opening-order.cover-first .order-swap { order: 2; }
.opening-order.cover-first .intro-panel { order: 3; }
.order-swap { display: flex; align-items: center; justify-content: center; gap: 10px; }
.order-btn { width: 40px; height: 40px; min-height: 40px; padding: 0; border-radius: 50%; }

.colors { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.color .row { gap: 6px; flex-wrap: nowrap; }
.color input[type='color'] { width: 44px; height: 40px; padding: 2px; border-radius: 8px; flex-shrink: 0; cursor: pointer; }
.hex { font-family: ui-monospace, monospace; flex: 1; width: auto; min-width: 0; }
.two { gap: 10px; flex-wrap: wrap; }
.two .grow { flex: 1 1 140px; }
.time { flex: 0 1 140px; }
.checks { border: 0; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 6px; }
/* A field in a grid of checkboxes that takes a whole row (e.g. the ornate frames' style above its areas). */
.checks .full-row { grid-column: 1 / -1; margin-bottom: 4px; }
.checks .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.custom-ornaments { display: flex; flex-direction: column; gap: 10px; }
.custom-ornaments p { margin: 0; }
.checks legend { font-weight: 600; font-size: 0.9rem; margin-bottom: 6px; padding: 0; }
.check { display: flex; flex-direction: row; align-items: center; gap: 8px; font-weight: 400; }
.check input { width: auto; min-height: 0; }
textarea { resize: vertical; }

.picker-label { font-weight: 600; font-size: 0.9rem; }
.gallery-edit { display: flex; flex-direction: column; gap: 6px; }
.thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; }
.thumb-item { position: relative; aspect-ratio: 1; border-radius: 8px; overflow: hidden; border: 1px solid var(--c-border); }
.thumb-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
.thumb-actions { position: absolute; inset: auto 0 0 0; display: flex; justify-content: space-between; padding: 4px; background: linear-gradient(transparent, rgb(0 0 0 / 0.55)); }
.thumb-actions .btn-icon { width: 26px; height: 26px; min-height: 26px; padding: 0; border-radius: 50%; background: rgb(255 255 255 / 0.9); color: #222; border: 0; }
.thumb-add {
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 0.8rem;
  border-style: dashed;
}
.lang-tabs { margin-top: -4px; }
.bank-edit { display: flex; flex-direction: column; gap: 10px; }
.bank-slot { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border: 1px solid var(--c-border); border-radius: 10px; background: var(--c-bg); }
.bank-account, .bank-legacy { display: flex; align-items: center; gap: 6px; margin: 0; }
.bank-account { color: var(--c-muted); }
.bank-legacy { color: var(--c-warn); }
.part-edit { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--c-border); border-radius: 10px; background: var(--c-bg); }
.part-head { gap: 4px; }
.part-head .btn-icon, .moment-actions .btn-icon { width: 32px; height: 32px; min-height: 32px; padding: 0; justify-content: center; }
.part-head .danger, .moment-actions .danger { color: var(--c-danger); }
.moments-edit { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
/* Each moment on two lines (the panel is narrow): number, time and buttons; then what happens. */
.moment-edit { display: grid; grid-template-columns: 22px minmax(0, 150px) 1fr auto; align-items: center; gap: 6px; padding-bottom: 6px; border-bottom: 1px dashed var(--c-border); }
.moment-edit:last-child { border-bottom: 0; }
.moment-what { grid-column: 2 / -1; }
.moment-actions { grid-row: 1; grid-column: 4; }
.moment-n { width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; color: var(--c-primary); border: 1px solid var(--c-primary); }
.moment-actions { display: inline-flex; }
.add-moment { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; }
.add-part { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-style: dashed; }
.song { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.song .btn-small { display: inline-flex; align-items: center; gap: 4px; }
.song-player { width: 100%; height: 40px; }
.photo-position { display: grid; gap: 10px; }
.volume { padding: 0; min-height: 0; accent-color: var(--c-primary); }
.slug-row { display: flex; align-items: center; gap: 6px; }
.slug-row .prefix { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
.slug-row input { flex: 1; min-width: 0; }

.preview { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
.preview-bar { gap: 6px; flex-wrap: wrap; }
.preview-area { height: min(78vh, 760px); min-height: 460px; border-radius: 10px; background: var(--c-bg); }
.segmented { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--c-border); border-radius: 10px; }
.segmented button { border: 0; background: none; display: inline-flex; align-items: center; gap: 4px; }
.segmented button.active { background: var(--c-primary); color: #fff; }
.segmented .btn-icon { width: 34px; height: 34px; min-height: 34px; padding: 0; justify-content: center; }

.preview-dialog { display: flex; flex-direction: column; gap: 10px; flex: 1; min-height: 0; }
.preview-dialog .btn-small { display: inline-flex; align-items: center; gap: 4px; }
.preview-stage { flex: 1; min-height: 0; border-radius: 12px; background: color-mix(in srgb, var(--c-bg) 70%, #000 30%); }
@media (max-width: 599px) {
  .device-label { display: none; }
}
/* A field that isn't a label (the cover description's editor), laid out as one. */
.field { display: flex; flex-direction: column; gap: 4px; font-size: 0.9rem; font-weight: 500; }
.field > :not(span) { font-weight: 400; }
/* The cover description's settings, as a row of its editor's toolbar: small sliders with an icon, compact menus. */
.desc-tools { display: contents; }
.desc-tools .slider { display: inline-flex; flex-direction: row; align-items: center; gap: 4px; font-size: 0.8rem; font-weight: 500; font-variant-numeric: tabular-nums; }
.desc-tools input[type='range'] { width: 84px; min-height: 0; padding: 0; border: 0; background: none; accent-color: var(--c-primary); }
.desc-tools select { width: auto; max-width: 170px; min-height: 0; height: 32px; padding: 0 4px; border-radius: 8px; cursor: pointer; }
.desc-tools button { min-height: 0; width: 32px; height: 32px; padding: 0; border-radius: 8px; }
.desc-tools svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
</style>

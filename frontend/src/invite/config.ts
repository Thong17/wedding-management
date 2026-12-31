/**
 * The e-invite design, shared by the editor, its previews and the public page. Mirrors
 * backend/invites/config.py: same keys, option lists and defaults. The server cleans every save, so
 * this side only needs to know the shape and the choices.
 *
 * The invitation's words are written per language (content.text.km / content.text.en) so guests can
 * switch between Khmer and English; content.language is the one it opens in. Version 1 designs (one
 * language, the words directly in content) are converted by withDefaults.
 */

/**
 * "classic" is a wedding; "birthday" has one honoree (partner1) and an optional milestone line (partner2);
 * "party" (a gala, an anniversary, a company party) has the event's title (partner1) and an optional subtitle (partner2).
 */
export const TEMPLATES = ['classic', 'birthday', 'party'] as const
/** romantic-khmer: the romantic script with Khmer in a handwritten script too (Freehand) instead of Moul. */
/** khmer-koulen / khmer-taprom / khmer-bayon: Khmer display fonts for the names (Latin names in Playfair). */
export const FONTS = ['classic', 'romantic', 'modern', 'khmer-royal', 'khmer-elegant', 'romantic-khmer', 'khmer-koulen', 'khmer-taprom', 'khmer-bayon'] as const
/** The cover heading's font: as before ("default"), or a font pairing's names font. */
export const COVER_TITLE_FONTS = ['default', ...FONTS] as const
export const CARD_STYLES = ['framed', 'ornate', 'minimal'] as const
/** How the programme's moments are drawn: a winding road, or a straight line down the middle. */
export const ROUTE_STYLES = ['road', 'line'] as const
/**
 * Where the ornate gold frame (corner flourishes, a diamond on top) is used. Areas left out get a plain
 * frame (programme, maps, gifts), a plain double line (moments) or none (hero photo, names, gallery).
 * "programme" is each programme part's panel, "moments" the boxes of its moments; before version 3 the
 * one "programme" area covered both (see withDefaults). "countdown" is the countdown's boxes; before
 * version 4 they followed "names".
 */
export const ORNATE_AREAS = ['hero', 'names', 'countdown', 'programme', 'moments', 'maps', 'gifts', 'gallery'] as const
/** The ornate frame's look (src/invite/ornate.css). */
export const ORNATE_STYLES = ['royal', 'khmer', 'chinese', 'minimal', 'modern', 'floral', 'party', 'gala'] as const
/**
 * A design within the frame style (Floral: A rosette, B peony, C blossom, D damask; Party: A balloons, B sparkle,
 * C cake, D cute; Gala: A filigree, B Art Deco, C laurel, D jewel; Khmer traditional: A kbach bloom, B kbach flame,
 * C lotus, D Angkor); styles without designs ignore it. "custom": the organizer's own uploaded SVG corner, top
 * ornament and divider (design.custom_*, src/invite/customOrnaments.ts); pieces not uploaded are design A's.
 */
export const ORNATE_VARIANTS = ['a', 'b', 'c', 'd', 'custom'] as const
/**
 * The frame style's tone. Floral and Party: plain gold, or colorful (Floral: pink petals, green leaves; Party:
 * rainbow pastels). Gala and Khmer traditional: classic (flat gold) or premium (gold foil, a second inner rule
 * and a soft glow). The Custom design also has "original": its drawings in their own colours, not gold.
 */
export const ORNATE_TONES = ['plain', 'colorful', 'classic', 'premium', 'original'] as const
/** The frame styles that come in designs (ORNATE_VARIANTS) and tones; each style's tones, its default first. */
export const STYLE_TONES: Partial<Record<OrnateStyle, readonly OrnateTone[]>> = {
  floral: ['plain', 'colorful'],
  party: ['plain', 'colorful'],
  gala: ['classic', 'premium'],
  khmer: ['classic', 'premium'],
}
export const STYLES_WITH_VARIANTS = Object.keys(STYLE_TONES) as readonly OrnateStyle[]
/**
 * How the drawn cover opens. An intro animation from the platform's library (image frames; its id in
 * animation.intro, its frames and end scene in the invite's `openings`) is separate: it plays first.
 */
export const OPENING_STYLES = ['gatefold', 'envelope', 'fade'] as const
/** How the words and pictures come in as they scroll into view: fading in while rising (as before), fading in, or growing into place. */
export const REVEAL_EFFECTS = ['fade_up', 'fade', 'scale'] as const
/** The guest-name card's tone: its own colours, or painted in the invitation's gold or gold foil. */
export const GUEST_CARD_TONES = ['original', 'gold', 'foil'] as const
/** Which corner the Custom design's corner drawing is drawn for; the other three are mirrored from it. */
export const CORNERS = ['tl', 'tr', 'bl', 'br'] as const
export const EMBLEMS = ['monogram', 'seal', 'image', 'cake', 'none'] as const
/** The drifting particles' shapes, any of them mixed; none chosen: glowing sparks, or confetti with the Gala frames. */
export const PARTICLE_STYLES = ['glow', 'confetti', 'petals', 'stars', 'snow'] as const
export type ParticleKind = (typeof PARTICLE_STYLES)[number]
export const LANGUAGES = ['km', 'en'] as const
/** Background music: tunes the browser plays itself (no files), the organizer's own song, or none. */
export const MUSIC = ['musicbox', 'harp', 'upload', 'none'] as const
export const MAX_GALLERY = 12
export const MAX_BANK_QRS = 2
/**
 * The invitation's functions: blocks guests use, each switched on or off, shown in `features.order` between the
 * gallery and the closing words. rsvp: a guest says how many are coming; outfit: the colours to wear; wishes:
 * guests write a wish; photos: guests upload photos (the "photo hunter"). Wishes and photos show once approved.
 */
export const FEATURES = ['rsvp', 'outfit', 'wishes', 'photos'] as const
export type Feature = (typeof FEATURES)[number]
export const MAX_OUTFITS = 12
/** The RSVP's headcount: 0 (can't come) to this. */
export const MAX_RSVP = 10
/** A wish: at most this many characters of text. */
export const MAX_WISH = 500
/** A guest's photo as taken (a full-resolution photo from the newest phones fits). */
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024
/** The copy of it guests see: its longest side. */
export const PHOTO_DISPLAY_SIDE = 2048
/** The grid's copy of a guest's photo, and the tiny one shown blurred while it loads. */
export const PHOTO_THUMB_SIDE = 640
export const PHOTO_BLUR_SIDE = 16
/** What a guest sees as the outfit: a colour, an optional photo (an upload id) and a title per language. */
export interface OutfitItem {
  color: string
  image: number | null
  title_km: string
  title_en: string
}
export interface InviteFeatures {
  order: Feature[]
  rsvp: { enabled: boolean }
  outfit: { enabled: boolean; items: OutfitItem[] }
  wishes: { enabled: boolean }
  photos: { enabled: boolean }
}
export const defaultFeatures = (): InviteFeatures => ({
  order: [...FEATURES],
  rsvp: { enabled: false },
  outfit: { enabled: false, items: [] },
  wishes: { enabled: false },
  photos: { enabled: false },
})
/** cover_title: the heading at the top of the closed cover (blank: the default, e.g. "Wedding invitation"). */
/** cover_description: a description on the closed cover, as the designer's text editor writes it (HTML, kept to an
 * allow-list: richtext.ts safeCoverText); blank: none. Placed by animation.cover_desc_*. */
export const TEXT_KEYS = ['greeting', 'title', 'partner1', 'partner2', 'message', 'thanks', 'apology', 'cover_title', 'cover_description'] as const

export type InviteTemplate = (typeof TEMPLATES)[number]
export type InviteFont = (typeof FONTS)[number]
export type CoverTitleFont = (typeof COVER_TITLE_FONTS)[number]
/** The cover description's font: the cover's usual, the invitation's text font, or a font pairing's names font. */
export const COVER_DESC_FONTS = ['default', 'invitation', ...FONTS] as const
export type CoverDescFont = (typeof COVER_DESC_FONTS)[number]
export type CardStyle = (typeof CARD_STYLES)[number]
export type RouteStyle = (typeof ROUTE_STYLES)[number]
export type OrnateArea = (typeof ORNATE_AREAS)[number]
export type OrnateStyle = (typeof ORNATE_STYLES)[number]
export type OrnateVariant = (typeof ORNATE_VARIANTS)[number]
export type OrnateTone = (typeof ORNATE_TONES)[number]
export type OpeningStyle = (typeof OPENING_STYLES)[number]
export type RevealEffect = (typeof REVEAL_EFFECTS)[number]
export type Emblem = (typeof EMBLEMS)[number]
export type GuestCardTone = (typeof GUEST_CARD_TONES)[number]
export type Corner = (typeof CORNERS)[number]
export type InviteLanguage = (typeof LANGUAGES)[number]
export type Music = (typeof MUSIC)[number]

/** The invitation's words in one language. Dates, times, places and maps are in the programme. */
export type InviteText = Record<(typeof TEXT_KEYS)[number], string>

/**
 * The programme: parts of the day (e.g. the morning at the bride's home, the evening at a hotel), each
 * with its own date, place and map, holding its moments in order (6:30 guests arrive, 7:00 start, …).
 */
export const MAX_PARTS = 10
export const MAX_MOMENTS = 30
export interface PartText {
  /** e.g. "Morning", "Wedding reception". */
  title: string
  place: string
  address: string
}
export interface ProgrammeMoment {
  /** HH:MM, or blank. */
  time: string
  text: Record<InviteLanguage, { title: string }>
}
export interface ProgrammePart {
  /** ISO date, or blank. */
  date: string
  maps_url: string
  text: Record<InviteLanguage, PartText>
  items: ProgrammeMoment[]
}
/** A part of the programme as shown in one language. */
export type PartView = Omit<ProgrammePart, 'text' | 'items'> & PartText & { items: { time: string; title: string }[] }

const emptyPartText = (): PartText => ({ title: '', place: '', address: '' })
export const newMoment = (): ProgrammeMoment => ({ time: '', text: { km: { title: '' }, en: { title: '' } } })
export const newPart = (): ProgrammePart => ({
  date: '',
  maps_url: '',
  text: { km: emptyPartText(), en: emptyPartText() },
  items: [newMoment()],
})

/** A stored part with every field (older or partial data filled in). */
function completePart(part: Partial<ProgrammePart>): ProgrammePart {
  return {
    date: part.date ?? '',
    maps_url: part.maps_url ?? '',
    text: { km: { ...emptyPartText(), ...part.text?.km }, en: { ...emptyPartText(), ...part.text?.en } },
    items: (part.items ?? []).map((m) => ({
      time: m.time ?? '',
      text: { km: { title: m.text?.km?.title ?? '' }, en: { title: m.text?.en?.title ?? '' } },
    })),
  }
}

export interface InviteConfig {
  version: number
  /** Follows the event's type (the server sets it on every save). */
  template: InviteTemplate
  design: {
    background: string
    text_color: string
    accent: string
    font: InviteFont
    card_style: CardStyle
    route_style: RouteStyle
    ornate_frames: OrnateArea[]
    ornate_style: OrnateStyle
    ornate_variant: OrnateVariant
    ornate_tone: OrnateTone
    /**
     * The Custom design's own SVG drawings (upload ids, kind "svg"; their markup is in the invite's
     * `ornaments`): a corner (drawn for custom_corner_from, mirrored for the others), the top-edge ornament
     * and the divider.
     */
    custom_corner: number | null
    custom_corner_from: Corner
    /** The corner drawing's size, as a percentage of its usual size, 40–200. */
    custom_corner_size: number
    /** Moves the corners vertically, as a percentage of their size, −30–30: positive toward the middle. */
    custom_corner_y: number
    custom_top: number | null
    custom_divider: number | null
    /** The couple's names, as a percentage of their usual size (cover and card), 60–160. */
    names_size: number
    /** The names on the closed cover, the same way; older designs (one setting for both) take names_size. */
    cover_names_size: number
    /** The names on the cover per language (60–160); older designs take cover_names_size, kept for an older release. */
    cover_names_size_km: number
    cover_names_size_en: number
    /** The cover's heading, per language like its words: its size (60–160, % of its usual size) and its font. */
    cover_title_size_km: number
    cover_title_size_en: number
    cover_title_font_km: CoverTitleFont
    cover_title_font_en: CoverTitleFont
    /** Or in the invitation's own font (font), over cover_title_font_*: a key of its own, so an older version (which
     * ignores it) still shows the heading. New invitations start with it (the server's default); older ones don't. */
    cover_title_follow_km: boolean
    cover_title_follow_en: boolean
    /** How far the cover's and the ornate card's corner ornaments sit from their border, as a percentage of their size, -30–20 (0 = the style's own). */
    ornate_spacing: number
    /** The space from the screen's top to the open invitation, in pixels, 0–100; null: as before (growing with the width, 16–56 px). */
    space_top_px: number | null
    /** The space below the invitation's end (its service card), as a percentage of the usual space, 0–300. */
    space_bottom: number
    /** Which part of the main photo shows: 0–100 % across and down (50 = centre). */
    hero_x: number
    hero_y: number
    gold_corners: boolean
    gold_border: boolean
    gold_dividers: boolean
    sparkles: boolean
    /** A large countdown to the wedding, between the date and the programme. */
    countdown: boolean
    /** The words' and pictures' entrance as they scroll into view, and whether one after another (or together). */
    reveal_effect: RevealEffect
    reveal_sequence: boolean
  }
  content: {
    /** The language the invitation opens in; guests can switch. */
    language: InviteLanguage
    /** The opened invitation locked to one language: shown only in it, without the button to switch ("": guests
     * can switch). The cover has its own (animation.cover_language_lock). */
    language_lock: '' | InviteLanguage
    text: Record<InviteLanguage, InviteText>
    /** The programme: parts of the day, each with its moments. */
    timeline: ProgrammePart[]
    /** Picture ids (see images maps). */
    hero_photo: number | null
    gallery: number[]
    /** Bank QR codes for gifts (at most two), at the very bottom, below the apology note. */
    bank_qrs: BankQr[]
    /** A big faint number behind the names on the cover and card (e.g. "10"), and its raised suffix ("th"); '' = none. */
    backdrop_number: string
    backdrop_suffix: string
  }
  animation: {
    /** Whether there is a drawn cover that opens (its style, colour, guest lines, picture and emblem). */
    enabled: boolean
    style: OpeningStyle
    /** The intro animation from the library (an id), played before the cover (or the invitation), or null. */
    intro: number | null
    cover_color: string
    /** The cover's own accent colour ("" for Appearance's accent) and text colour ("" for cream or dark, whichever
     * reads on cover_color). */
    cover_accent: string
    cover_text_color: string
    emblem: Emblem
    particles: boolean
    /** The particles' shapes, mixed (none: the usual sparks, or confetti with the Gala frames). */
    particle_styles: ParticleKind[]
    /** The particles' colour, or "" for the default (gold on the cover, the accent behind the open invitation). */
    particle_color: string
    /** How many particles, in % of the usual (20–300). */
    particle_amount: number
    /** How big, in % of the usual (50–300). */
    particle_size: number
    /** On a library animation's end scene: how much the scene behind the see-through card is blurred (0–20 px). */
    card_blur: number
    /** The card's wash of colour there, or "" for the invitation's background colour. */
    card_color: string
    /** How strong that colour is (0–90 %). */
    card_opacity: number
    /** With a cover picture: the cover's frame and a dark shade over the picture too (older designs: yes). */
    cover_frame: boolean
    /** The "You are cordially invited / Our honoured guest" lines on the cover (a guest's name can come from the link). */
    cover_guest: boolean
    /** A card (picture or SVG upload) the guest's name is written on, centred, instead of the small ornate frame. */
    cover_guest_card: number | null
    cover_guest_card_tone: GuestCardTone
    /** The card's width, in % of the cover's (40–100). */
    cover_guest_card_size: number
    /** The guest's name size in % (50–160), with or without a card, apart from the card's size. */
    cover_guest_name_size: number
    /** The guest's name size per language (50–160); older designs take cover_guest_name_size, kept for an older release. */
    cover_guest_name_size_km: number
    cover_guest_name_size_en: number
    /** On a card: how far the name moves up (minus) or down, in % of the card's height (−30–30). */
    cover_guest_name_y: number
    /** The cover locked to one language, apart from the opened invitation's (content.language_lock); "": guests
     * can switch. */
    cover_language_lock: '' | InviteLanguage
    /** The cover's border and its ornaments (the invitation's frame style), or a plain cover. */
    cover_border: boolean
    /** With an intro animation too: the cover first, then the intro (false: the intro first, as before). */
    cover_first: boolean
    /** Opening style "None": the cover without a background of its own, its words on the intro's frame (with an
     * intro; `style` stays one of OPENING_STYLES, so an older version plays that one instead). */
    cover_blend: boolean
    /** How far each line of the cover moves up (minus) or down, in % of the cover's height (−50–50): the heading,
     * the couple's names, the guest lines and "tap to open"; per language, as the words differ in each. */
    cover_title_y_km: number
    cover_title_y_en: number
    cover_names_y_km: number
    cover_names_y_en: number
    cover_guest_y_km: number
    cover_guest_y_en: number
    cover_hint_y_km: number
    cover_hint_y_en: number
    /** The cover description, per language: where its middle sits, in % of the cover's height from its top (0–100), its
     * width in % of the cover's (30–100) and its text size in pixels on a phone (10–48: richtext.ts COVER_PX; a little
     * larger on a wider screen). */
    cover_desc_at_km: number
    cover_desc_at_en: number
    cover_desc_width_km: number
    cover_desc_width_en: number
    cover_desc_px_km: number
    cover_desc_px_en: number
    /** Its line height in % of its text size (100–250; null: the usual), and its font: the cover's usual (default), the
     * invitation's text font (invitation) or a font pairing's names font. */
    cover_desc_line_km: number | null
    cover_desc_line_en: number | null
    cover_desc_font_km: CoverDescFont
    cover_desc_font_en: CoverDescFont
    /** The cover's layout per screen shape, set by dragging its items in the designer's preview: a value here takes
     * priority over the field above for that item on that screen (coverLayout.ts), the fields left as they are. */
    cover_screens: CoverScreens
    cover_image: number | null
    /** A see-through picture (PNG or WebP) drawn in front of the cover's words, or null. */
    cover_decor: number | null
    emblem_image: number | null
  }
  /** The functions guests use (RSVP, outfit, wishes, photos) and their order. */
  features: InviteFeatures
  audio: {
    music: Music
    /** The organizer's song (an upload id), for music = 'upload'. */
    music_file: number | null
    /** 0–100. */
    volume: number
    /** A soft chime when the invitation opens. */
    open_sound: boolean
  }
}

/** What the invitation shows in one language: the words with the dates and pictures. */
export type InviteView = InviteText &
  Omit<InviteConfig['content'], 'text' | 'timeline'> & {
    timeline: PartView[]
    /** The event's date and venue (the venue is shown only without a programme). */
    date: string
    venue: string
  }

/**
 * A bank QR code for gifts, with an optional label (bank or account name). `qr`: a protected code (its
 * picture checked by the server each time it's loaded, see bank_qr_files); `image`: an ordinary picture,
 * as codes were before they were protected (kept where it is, but new codes are protected ones).
 */
export type BankQr = { qr: number; label: string } | { image: number; label: string }

/** A protected bank QR code's checked link and the account holder's name read from its KHQR. */
export interface BankQrFile {
  url: string
  account_name: string
}
export type BankQrFiles = Record<string, BankQrFile>

/** A bank QR code as the invitation shows it (card and dialog). `accountName`: from a protected code's KHQR. */
export interface OpenBankQr {
  url: string
  label: string
  accountName: string
  /** The server checks this picture each time it's loaded (a protected code). */
  verified: boolean
}

/** Screens the editor can preview on. */
export type PreviewDevice = 'phone' | 'tablet' | 'desktop'

/** The cover's items laid out per screen (animation.cover_screens): position (y), scale (size), width (the description). */
export type CoverBox = 'title' | 'names' | 'guest' | 'desc' | 'hint' | 'emblem'
export type CoverBoxField = 'y' | 'size' | 'width'
export type CoverScreens = Partial<Record<PreviewDevice, Partial<Record<InviteLanguage, Partial<Record<CoverBox, Partial<Record<CoverBoxField, number>>>>>>>>

/**
 * An opening animation from the platform's library, as a page plays it. `frames_url` has "{n}" where the
 * frame's number goes (0 first); the end scene's background stays behind the invitation once it has played,
 * with the decorations at the left and right edges.
 */
export interface InviteOpening {
  id: number
  name: string
  /** scroll: the guest's scrolling moves through the frames (both ways); autoplay: a tap plays them at `fps`. */
  playback: 'scroll' | 'autoplay'
  /** On a screen of another shape than its frames: filling it and cropping (cover, also when missing), or stretched
   * to its corners (stretch). The frames, the idle loop and the end scene's background and overlay, every version. */
  fit?: 'cover' | 'stretch'
  fps: number
  /** Scroll: how many screen heights of scrolling play the whole sequence. */
  scroll_screens: number
  frame_count: number
  width: number
  height: number
  frames_url: string | null
  background: string | null
  /** The overlay (`background`) in front of the words, see-through in the middle (missing: yes, as before);
   * false: behind the words, over the last frame (any picture). Each screen's version has its own. */
  background_front?: boolean
  left: string | null
  right: string | null
  /** A layer uploaded as an animation: its frames, played by the page (null: a still picture, or none). */
  /** A loop on the intro's first screen until the guest scrolls or taps: its frame 0, and its frames. */
  idle?: string | null
  idle_frames?: LayerFrames | null
  background_frames?: LayerFrames | null
  left_frames?: LayerFrames | null
  right_frames?: LayerFrames | null
  /** How the left and right decorations come in as the invitation shows, and go as the intro comes back. */
  left_motion?: DecorMotion
  right_motion?: DecorMotion
  /** Its tablet and laptop versions (frames and end scene of their own), played on a screen nearer their shape
   * (invite/openingScreen.ts). Absent: the phone's everywhere. */
  screens?: Partial<Record<OpeningScreenKey, OpeningScreenView>>
}
export type OpeningScreenKey = 'tablet' | 'desktop'
/** A tablet or laptop version: the frame and end-scene fields of InviteOpening, its own. */
export type OpeningScreenView = Pick<
  InviteOpening,
  'frame_count' | 'width' | 'height' | 'frames_url' | 'background' | 'background_front' | 'left' | 'right' | 'idle' | 'idle_frames' | 'background_frames' | 'left_frames' | 'right_frames'
>
/** An end-scene layer's animation: `frames_url` with "{n}" (0 first), each frame's length in ms, how many
 * times it plays (0: forever) and whether it plays forward then back (smooth). */
export interface LayerFrames {
  frames_url: string
  count: number
  durations: number[]
  loops: number
  smooth: boolean
}
export type DecorMove = 'none' | 'fade' | 'slide'
export interface DecorMotion {
  enter: DecorMove
  exit: DecorMove
}
/** Library opening animations by id (as a string key). */
export type InviteOpenings = Record<string, InviteOpening>

/** Upload id (as a string key) → URL: pictures and the song. */
export type InviteImages = Record<string, string>
/** The invite's SVG drawings for the Custom frame design: upload id → SVG markup (cleaned by the server). */
export type InviteOrnaments = Record<string, string>

export const emptyText = (): InviteText => ({ greeting: '', title: '', partner1: '', partner2: '', message: '', thanks: '', apology: '', cover_title: '', cover_description: '' })

export function defaultConfig(): InviteConfig {
  return {
    version: 4,
    template: 'classic',
    design: {
      background: '#fbf6ee',
      text_color: '#4a1d27',
      accent: '#c9a14a',
      font: 'classic',
      card_style: 'framed',
      route_style: 'road',
      ornate_frames: [...ORNATE_AREAS],
      ornate_style: 'royal',
      ornate_variant: 'a',
      ornate_tone: 'plain',
      custom_corner: null,
      custom_corner_from: 'tl',
      custom_corner_size: 100,
      custom_corner_y: 0,
      custom_top: null,
      custom_divider: null,
      names_size: 100,
      cover_names_size: 100,
      cover_names_size_km: 100,
      cover_names_size_en: 100,
      cover_title_size_km: 100,
      cover_title_size_en: 100,
      cover_title_font_km: 'default',
      cover_title_font_en: 'default',
      cover_title_follow_km: false,
      cover_title_follow_en: false,
      ornate_spacing: 0,
      space_top_px: null,
      space_bottom: 100,
      hero_x: 50,
      hero_y: 50,
      gold_corners: true,
      gold_border: true,
      gold_dividers: true,
      sparkles: true,
      countdown: true,
      reveal_effect: 'fade_up',
      reveal_sequence: true,
    },
    content: {
      language: 'km',
      language_lock: '',
      text: { km: emptyText(), en: emptyText() },
      timeline: [],
      hero_photo: null,
      gallery: [],
      bank_qrs: [],
      backdrop_number: '',
      backdrop_suffix: '',
    },
    animation: {
      enabled: true,
      style: 'gatefold',
      intro: null,
      cover_decor: null,
      cover_color: '#6e1423',
      cover_accent: '',
      cover_text_color: '',
      emblem: 'monogram',
      particles: true,
      particle_styles: [],
      particle_color: '',
      particle_amount: 100,
      particle_size: 100,
      card_blur: 6,
      card_color: '',
      card_opacity: 12,
      cover_frame: false,
      cover_guest: true,
      cover_guest_card: null,
      cover_guest_card_tone: 'original',
      cover_guest_card_size: 80,
      cover_guest_name_size: 100,
      cover_guest_name_size_km: 100,
      cover_guest_name_size_en: 100,
      cover_guest_name_y: 0,
      cover_language_lock: '',
      cover_border: true,
      cover_first: false,
      cover_blend: false,
      cover_title_y_km: 0,
      cover_title_y_en: 0,
      cover_names_y_km: 0,
      cover_names_y_en: 0,
      cover_guest_y_km: 0,
      cover_guest_y_en: 0,
      cover_hint_y_km: 0,
      cover_hint_y_en: 0,
      cover_desc_at_km: 62,
      cover_desc_at_en: 62,
      cover_desc_width_km: 80,
      cover_desc_width_en: 80,
      cover_desc_px_km: 15,
      cover_desc_px_en: 15,
      cover_desc_line_km: null,
      cover_desc_line_en: null,
      cover_desc_font_km: 'default',
      cover_desc_font_en: 'default',
      cover_screens: {},
      cover_image: null,
      emblem_image: null,
    },
    features: defaultFeatures(),
    audio: { music: 'musicbox', music_file: null, volume: 60, open_sound: true },
  }
}

/** A stored design's functions, complete (an older design has none: all off, in the usual order). */
function completeFeatures(stored: Partial<InviteFeatures> | undefined): InviteFeatures {
  const base = defaultFeatures()
  const order = stored?.order?.length === FEATURES.length && FEATURES.every((f) => stored.order!.includes(f)) ? [...stored.order] : base.order
  return {
    order,
    rsvp: { enabled: !!stored?.rsvp?.enabled },
    outfit: { enabled: !!stored?.outfit?.enabled, items: (stored?.outfit?.items ?? []).map((item) => ({ color: item.color, image: item.image ?? null, title_km: item.title_km ?? '', title_en: item.title_en ?? '' })) },
    wishes: { enabled: !!stored?.wishes?.enabled },
    photos: { enabled: !!stored?.photos?.enabled },
  }
}

/**
 * The guest's name size. The name on a card used to grow and shrink with the card (its size at the default
 * 80% card is today's 100%): an older design with a card keeps its name as it was (as the server does).
 */
function guestNameSize(stored: Partial<InviteConfig['animation']> | undefined): number {
  if (stored?.cover_guest_name_size != null) return stored.cover_guest_name_size
  if (stored?.cover_guest_card == null) return 100
  const size = Math.round(((stored.cover_guest_card_size ?? 80) / 80) * 100 / 5) * 5
  return Math.min(160, Math.max(50, size))
}

type StoredContent = Partial<InviteConfig['content']> & Partial<InviteText>

/** The language the cover is locked to (none without the cover), and the opened invitation's; "" for none. */
export const coverLanguageLock = (config: InviteConfig): '' | InviteLanguage => (config.animation.enabled ? config.animation.cover_language_lock : '')
export const contentLanguageLock = (config: InviteConfig): '' | InviteLanguage => config.content.language_lock
/** The language an invitation shows first: the cover's (or, without one, the opened invitation's) lock, else the
 * one it opens in. */
export const openingLanguage = (config: InviteConfig): InviteLanguage =>
  (config.animation.enabled ? coverLanguageLock(config) : contentLanguageLock(config)) || config.content.language

/** A complete design from a stored or partial one (sections and keys missing from it get defaults). */
/** The particles' shapes for a design (none chosen: confetti with the Gala frames, else glowing sparks). */
export function particleKinds(config: InviteConfig): ParticleKind[] {
  const chosen = config.animation.particle_styles
  if (chosen?.length) return chosen
  return [config.design.ornate_style === 'gala' ? 'confetti' : 'glow']
}
/** How many particles: `usual`, scaled by the design's amount. */
export function particleCount(config: InviteConfig, usual: number): number {
  return Math.max(1, Math.round((usual * (config.animation.particle_amount ?? 100)) / 100))
}
/** How big: `usual` (the particles' scale), scaled by the design's size. */
export function particleScale(config: InviteConfig, usual: number): number {
  return (usual * (config.animation.particle_size ?? 100)) / 100
}
/** The particles' colour: the organizer's, else `fallback`. */
export function particleColor(config: InviteConfig, fallback: string): string {
  return config.animation.particle_color || fallback
}

export function withDefaults(config: (Partial<Omit<InviteConfig, 'content'>> & { content?: StoredContent }) | null | undefined): InviteConfig {
  const base = defaultConfig()
  if (!config) return base
  const stored: StoredContent = config.content ?? {}
  const language = stored.language ?? base.content.language
  // Version 1: the words sat directly in content, in its one language.
  const text = stored.text ?? {
    [language]: Object.fromEntries(TEXT_KEYS.filter((k) => typeof stored[k] === 'string').map((k) => [k, stored[k]])),
  }
  // Only today's fields: older designs also had a date, time, venue, address and map here, now in the
  // programme, and keeping them would only make an unchanged design look edited.
  const words = (given?: Partial<InviteText>): InviteText =>
    Object.fromEntries(TEXT_KEYS.map((k) => [k, typeof given?.[k] === 'string' ? given[k] : ''])) as InviteText
  // The names' and the guest name's sizes on the cover used to be one for both languages: an older design keeps
  // that size in each (as the server does).
  const coverNames = config.design?.cover_names_size ?? config.design?.names_size ?? base.design.cover_names_size
  const guestName = guestNameSize(config.animation)
  return {
    ...base,
    ...config,
    version: 4,
    design: {
      ...base.design,
      ...config.design,
      // One names size used to cover both the card and the cover: an older design keeps its cover names as they were.
      cover_names_size: coverNames,
      cover_names_size_km: config.design?.cover_names_size_km ?? coverNames,
      cover_names_size_en: config.design?.cover_names_size_en ?? coverNames,
      ornate_frames: ornateFrames(config),
    },
    content: {
      language,
      language_lock: stored.language_lock ?? '',
      text: { km: words(text.km), en: words(text.en) },
      timeline: (stored.timeline ?? []).map(completePart),
      hero_photo: stored.hero_photo ?? null,
      gallery: stored.gallery ?? [],
      bank_qrs: (stored.bank_qrs ?? []).map((qr): BankQr =>
        'qr' in qr && qr.qr != null ? { qr: qr.qr, label: qr.label ?? '' } : { image: (qr as { image: number }).image, label: qr.label ?? '' },
      ),
      backdrop_number: stored.backdrop_number ?? '',
      backdrop_suffix: stored.backdrop_suffix ?? '',
    },
    animation: introFromSequence({
      ...base.animation,
      ...config.animation,
      cover_guest_name_size: guestName,
      cover_guest_name_size_km: config.animation?.cover_guest_name_size_km ?? guestName,
      cover_guest_name_size_en: config.animation?.cover_guest_name_size_en ?? guestName,
      // The cover's frame and shade used to be over every cover picture: an older design keeps them.
      cover_frame: config.animation?.cover_frame ?? true,
      cover_screens: config.animation?.cover_screens ?? {},
    }),
    features: completeFeatures(config.features),
    audio: { ...base.audio, ...config.audio },
  }
}

/**
 * A library animation used to be an opening style ("sequence", its id in animation.sequence) played instead of
 * the cover: now it is the intro, with no cover (as the server's upgrade does).
 */
function introFromSequence(animation: InviteConfig['animation']): InviteConfig['animation'] {
  const old = animation as Omit<InviteConfig['animation'], 'style'> & { style: string; sequence?: number | null }
  if (!('sequence' in old) && old.style !== 'sequence') return animation
  const { sequence, ...rest } = old
  if (old.style !== 'sequence') return rest as InviteConfig['animation']
  const intro = old.enabled ? (sequence ?? old.intro ?? null) : null
  return { ...rest, style: 'gatefold', enabled: false, intro } as InviteConfig['animation']
}

/**
 * The ornate areas; before version 3, "programme" also meant its moments, and before version 4 "names" also
 * meant the countdown's boxes: now areas of their own (as the server's upgrade does).
 */
function ornateFrames(config: { version?: number; design?: Partial<InviteConfig['design']> }): OrnateArea[] {
  const areas = config.design?.ornate_frames ?? defaultConfig().design.ornate_frames
  const version = config.version ?? 1
  const upgraded = [...areas]
  if (version < 3 && upgraded.includes('programme') && !upgraded.includes('moments')) {
    upgraded.splice(upgraded.indexOf('programme') + 1, 0, 'moments')
  }
  if (version < 4 && upgraded.includes('names') && !upgraded.includes('countdown')) {
    upgraded.splice(upgraded.indexOf('names') + 1, 0, 'countdown')
  }
  return version >= 4 ? areas : upgraded
}

const other = (language: InviteLanguage): InviteLanguage => (language === 'km' ? 'en' : 'km')

// Left blank in one language, these show the other language's words (the names, the message), so a
// one-language invitation still reads fully. A blank title or greeting shows the language's own default
// wording instead (invite/labels.ts).
const BORROWED: readonly string[] = ['partner1', 'partner2', 'message', 'thanks', 'apology']

/**
 * What the invitation shows in `language`: its words there (some borrowed from the other language when
 * blank, see BORROWED), the programme, and the event's date and venue.
 */
export function viewIn(config: InviteConfig, language: InviteLanguage, event?: { date: string; venue: string } | null): InviteView {
  const { text, ...content } = config.content
  const words = text[language]
  const fallback = text[other(language)]
  const merged = Object.fromEntries(TEXT_KEYS.map((k) => [k, words[k] || (BORROWED.includes(k) ? fallback[k] : '')])) as InviteText
  // The programme borrows every word from the other language when blank there.
  const alt = other(language)
  const timeline: PartView[] = content.timeline.map(({ text: partText, items, ...part }) => ({
    ...part,
    title: partText[language].title || partText[alt].title,
    place: partText[language].place || partText[alt].place,
    address: partText[language].address || partText[alt].address,
    items: items.map((m) => ({ time: m.time, title: m.text[language].title || m.text[alt].title })),
  }))
  return {
    ...content,
    ...merged,
    timeline,
    language,
    date: event?.date ?? '',
    venue: event?.venue ?? '',
  }
}

/**
 * The initials for the monogram seal: the couple's, e.g. "S & D", or a birthday's honoree or a party's title
 * alone (their second line is a milestone or subtitle, not a name). Khmer names keep their first character.
 */
export function initials(names: Pick<InviteText, 'partner1' | 'partner2'>, template: InviteTemplate = 'classic'): [string, string] {
  const first = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? ''
  return [first(names.partner1), template === 'classic' ? first(names.partner2) : '']
}

/** Readable text color on a background: dark ink on light colors, ivory on dark ones. */
export function contrastOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#2b1418' : '#fbf3e4'
}

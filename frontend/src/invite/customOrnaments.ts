/**
 * The Custom frame design (design.ornate_variant "custom"): the organizer's own SVG drawings for the corners,
 * the top-edge ornament and the dividers, drawn in the invitation's gold like the built-in designs.
 *
 * Each drawing becomes a CSS mask (a data: or blob: URL, so no download and nothing cross-origin). Its dark parts show
 * and its white or transparent parts don't: a black-on-white drawing, even with a white background, keeps
 * exactly its lines, whatever their colours. In the Original colors tone (design.ornate_tone "original") the
 * drawings are pictures instead, in their own colours (class frames-custom-original). The corner is drawn for
 * one corner (design.custom_corner_from, top-left by default) and mirrored for the other three. Pieces not uploaded keep the frame style's
 * own (design A).
 *
 * The result goes on the invitation's root: classes frames-custom-corner / -top / -divider and the variables
 * ornate.css and InviteDivider.vue read (--custom-tl, -tr, -bl, -br, --custom-top, --custom-top-ratio,
 * --custom-divider, --custom-divider-ratio).
 */
import type { ComputedRef, InjectionKey } from 'vue'
import { STYLES_WITH_VARIANTS, type InviteConfig, type InviteOrnaments } from './config'

/** Provided by InvitationView: whether its dividers are the organizer's own drawing (InviteDivider). */
export const CUSTOM_DIVIDER: InjectionKey<ComputedRef<boolean>> = Symbol('custom-divider')

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

export interface Drawing {
  /** The drawing's own elements, as markup. */
  body: string
  viewBox: [number, number, number, number]
  /** Width ÷ height. */
  ratio: number
}

/** The drawing in an SVG document, or null when it isn't one (or has no usable viewBox). */
export function readDrawing(markup: string): Drawing | null {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) return null
  const serializer = new XMLSerializer()
  const body = Array.from(root.childNodes).map((n) => serializer.serializeToString(n)).join('')
  return { body, viewBox: box as Drawing['viewBox'], ratio: box[2] / box[3] }
}

/**
 * The drawing as an SVG document, optionally mirrored. As a mask (the default), its content goes through a
 * filter that turns darkness into opacity (alpha = alpha − luminance), so black shows fully, white not at all;
 * with `original`, it is the drawing as it is, in its own colours. A picture (PNG and the like) gets the same
 * rule with more contrast, alpha × 2.5 × (1 − luminance): a coloured picture's mid tones (gold on a transparent
 * background, say) show nearly fully instead of faintly, and white still stays empty.
 */
export function drawingSvg(drawing: Drawing, flipX = false, flipY = false, original = false): string {
  const [x, y, w, h] = drawing.viewBox
  const matrix = `${flipX ? -1 : 1} 0 0 ${flipY ? -1 : 1} ${flipX ? 2 * x + w : 0} ${flipY ? 2 * y + h : 0}`
  const content = `<g transform="matrix(${matrix})">${drawing.body}</g>`
  const alpha = /<image[\s>]/.test(drawing.body) ? '-0.5315 -1.788 -0.1805 2.5 0' : '-0.2126 -0.7152 -0.0722 1 0'
  return (
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" viewBox="${x} ${y} ${w} ${h}">` +
    (original
      ? content
      : `<defs><filter id="custom-ink" filterUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}" color-interpolation-filters="sRGB">` +
        `<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${alpha}"/></filter></defs>` +
        `<g filter="url(#custom-ink)">${content}</g>`) +
    `</svg>`
  )
}

/** Above this size a drawing is given to CSS as a blob: URL rather than a data: URL (see maskUrl). */
const BLOB_FROM = 32 * 1024
const blobUrls = new Map<string, string>()

/**
 * The drawing (drawingSvg) as a CSS url(). A small one is a data: URL. A large one (a drawing carrying a
 * picture, up to about 1 MB) is a blob: URL, made once per drawing and kept for the page's life: Chrome drops a
 * custom property whose value runs to a few megabytes, so four mirrored 1 MB corners as data: URLs showed as
 * plain gold boxes (nothing at all in Original colors).
 */
export function maskUrl(drawing: Drawing, flipX = false, flipY = false, original = false): string {
  const svg = drawingSvg(drawing, flipX, flipY, original)
  if (svg.length > BLOB_FROM && typeof URL.createObjectURL === 'function') {
    let url = blobUrls.get(svg)
    if (!url) {
      url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      blobUrls.set(svg, url)
    }
    return `url("${url}")`
  }
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}

/**
 * A picture (PNG, JPEG or WebP, as a data: URL) as an SVG drawing: the picture embedded at its own size, so it
 * is mirrored, painted gold or shown in its own colours exactly like a drawing (the server keeps such embedded
 * pictures, and nothing else of the kind).
 */
export function pictureSvg(dataUrl: string, width: number, height: number): string {
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}"><image href="${dataUrl}" width="${width}" height="${height}"/></svg>`
}

/**
 * Whether the design is Custom: only a frame style with designs has it; another style keeps its own look even
 * if Custom was picked under a style that has designs before (the design stays saved).
 */
export function isCustomDesign(design: Pick<InviteConfig['design'], 'ornate_style' | 'ornate_variant'>): boolean {
  return design.ornate_variant === 'custom' && STYLES_WITH_VARIANTS.includes(design.ornate_style)
}

export interface CustomLook {
  classes: string[]
  style: Record<string, string>
}

/** The classes and variables for the invitation's root; nothing unless the design is Custom. */
export function customOrnamentLook(design: InviteConfig['design'], ornaments: InviteOrnaments | undefined): CustomLook {
  const look: CustomLook = { classes: [], style: {} }
  if (!isCustomDesign(design) || !ornaments) return look
  const original = design.ornate_tone === 'original'
  if (original) look.classes.push('frames-custom-original')
  const drawing = (id: number | null) => (id != null && ornaments[String(id)] ? readDrawing(ornaments[String(id)]) : null)

  const corner = drawing(design.custom_corner)
  if (corner) {
    look.classes.push('frames-custom-corner')
    // Mirrored from the corner it is drawn for: flipped across where that corner and each other one differ.
    const from = design.custom_corner_from ?? 'tl'
    const at = (target: typeof from) =>
      maskUrl(corner, target[1] !== from[1], target[0] !== from[0], original)
    Object.assign(look.style, {
      '--custom-tl': at('tl'),
      '--custom-tr': at('tr'),
      '--custom-bl': at('bl'),
      '--custom-br': at('br'),
      '--custom-corner-size': String((design.custom_corner_size ?? 100) / 100),
      '--custom-corner-y': String((design.custom_corner_y ?? 0) / 100),
    })
  }
  const top = drawing(design.custom_top)
  if (top) {
    look.classes.push('frames-custom-top')
    Object.assign(look.style, { '--custom-top': maskUrl(top, false, false, original), '--custom-top-ratio': String(top.ratio) })
  }
  const divider = drawing(design.custom_divider)
  if (divider) {
    look.classes.push('frames-custom-divider')
    Object.assign(look.style, { '--custom-divider': maskUrl(divider, false, false, original), '--custom-divider-ratio': String(divider.ratio) })
  }
  return look
}

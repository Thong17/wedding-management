/**
 * A guest's wish, as a little formatted text: bold, italic, underline, paragraphs, line breaks and lists only.
 * The server already keeps nothing else (backend/invites/richtext.py); this second pass, rebuilding the wish
 * from an allow-list before it is shown as HTML, keeps the page safe even from a stored wish that isn't.
 */
import { MAX_WISH } from './config'

const TAGS: Record<string, string> = { P: 'p', DIV: 'p', BR: 'br', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', UL: 'ul', OL: 'ol', LI: 'li' }
const DROPPED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD', 'TITLE', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG', 'MATH'])

function rebuild(from: Node, into: Node, doc: Document) {
  for (const child of Array.from(from.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      into.appendChild(doc.createTextNode(child.textContent ?? ''))
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const name = (child as Element).tagName.toUpperCase()
      if (DROPPED.has(name)) continue
      const kept = TAGS[name]
      if (!kept) {
        rebuild(child, into, doc) // an unknown tag: its words only
      } else if (kept === 'br') {
        into.appendChild(doc.createElement('br'))
      } else {
        const element = doc.createElement(kept)
        rebuild(child, element, doc)
        into.appendChild(element)
      }
    }
  }
}

/** The wish's HTML with only the allowed tags, and no attributes. */
export function safeWish(html: string): string {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out = document.implementation.createHTMLDocument('')
  const root = out.createElement('div')
  rebuild(parsed.body, root, out)
  return root.innerHTML
}

/** The words of a wish being written (what counts against MAX_WISH). */
export function wishText(html: string): string {
  return new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body.textContent ?? ''
}

/** Whether a wish being written has words, and not too many. */
export const wishFits = (html: string) => {
  const text = wishText(html)
  return text.trim().length > 0 && text.length <= MAX_WISH
}

/*
 * The cover's description (content.text.*.cover_description), as the designer's text editor writes it: more than
 * a wish (alignment, text size, colour, lists, a decorative line), kept to an allow-list of its own, the same as the
 * server's (backend/invites/richtext.py clean_cover_text). The editor's own ways of writing these (<font size/color>,
 * align=, style="text-align/color/font-size") become the few forms kept:
 *   p / div / li: class al-left | al-center | al-right (a div stays a div: it may hold the decorative line);   span: class sz-s | sz-l | sz-xl or style --fs:<px>, and style color:#rrggbb (style="color:#rrggbb;--fs:18").
 */
const COVER_TAGS: Record<string, string> = {
  P: 'p', DIV: 'div', BR: 'br', HR: 'hr', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', UL: 'ul', OL: 'ol', LI: 'li', SPAN: 'span', FONT: 'span',
}
const COVER_DEPTH = 8
const ALIGNS = ['left', 'center', 'right']
const FONT_SIZES: Record<string, string> = { '1': 's', '2': 's', '4': 'l', '5': 'xl', '6': 'xl', '7': 'xl' }
const CSS_SIZES: Record<string, string> = { 'xx-small': 's', 'x-small': 's', small: 's', large: 'l', 'x-large': 'xl', 'xx-large': 'xl', 'xxx-large': 'xl' }
/** The sizes in pixels (on a phone; a little larger on a wider screen) the size menu offers, within the range kept. */
export const COVER_PX = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48] as const
const PX_RANGE = [10, 48]
/** A span's own size in pixels (its style --fs), or null. */
export function coverPx(from: Element): number | null {
  const part = (from.getAttribute('style') ?? '').split(';').map((p) => p.split(':')).find(([name]) => name?.trim().toLowerCase() === '--fs')
  const value = part?.slice(1).join(':').trim() ?? ''
  return /^\d{1,2}$/.test(value) && Number(value) >= PX_RANGE[0]! && Number(value) <= PX_RANGE[1]! ? Number(value) : null
}
/** The text editor's limit: characters of text in a cover description. */
export const MAX_COVER_TEXT = 1000

/** A colour as #rrggbb, or null (only hex and rgb() are understood). */
export function coverColour(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
    const hex = v.toLowerCase()
    return hex.length === 7 ? hex : `#${[...hex.slice(1)].map((c) => c + c).join('')}`
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/i.exec(v)
  if (rgb && rgb.slice(1, 4).every((n) => Number(n) <= 255)) return `#${rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
  return null
}

function coverAttrs(kept: string, from: Element, into: Element): boolean {
  const style = (from as HTMLElement).style
  const classes = from.classList
  if (kept === 'p' || kept === 'div' || kept === 'li') {
    let align = (from.getAttribute('align') || style?.textAlign || '').toLowerCase()
    align = ALIGNS.find((a) => classes.contains(`al-${a}`)) ?? align
    if (ALIGNS.includes(align)) into.className = `al-${align}`
    return true
  }
  if (kept === 'span') {
    const px = coverPx(from)
    let size = px ? undefined : ['s', 'l', 'xl'].find((s) => classes.contains(`sz-${s}`))
    if (!size && !px && from.tagName === 'FONT') size = FONT_SIZES[(from.getAttribute('size') ?? '').trim()]
    if (!size && !px) size = CSS_SIZES[(style?.fontSize ?? '').toLowerCase()]
    const colour = (from.tagName === 'FONT' ? coverColour(from.getAttribute('color')) : null) ?? coverColour(style?.color)
    if (size) into.className = `sz-${size}`
    const styles = [colour && `color:${colour}`, px && `--fs:${px}`].filter(Boolean)
    if (styles.length) into.setAttribute('style', styles.join(';'))
    return !!(size || colour || px) // a span carrying nothing is left out, its words kept
  }
  return true
}

function rebuildCover(from: Node, into: Node, doc: Document, depth: number) {
  for (const child of Array.from(from.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      into.appendChild(doc.createTextNode(child.textContent ?? ''))
      continue
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue
    const el = child as Element
    const name = el.tagName.toUpperCase()
    if (DROPPED.has(name)) continue
    const kept = COVER_TAGS[name]
    if (!kept || depth >= COVER_DEPTH) {
      rebuildCover(el, into, doc, depth) // an unknown tag (or too deep): its words only
    } else if (kept === 'br' || kept === 'hr') {
      into.appendChild(doc.createElement(kept))
    } else {
      const element = doc.createElement(kept)
      if (coverAttrs(kept, el, element)) {
        rebuildCover(el, element, doc, depth + 1)
        into.appendChild(element)
      } else rebuildCover(el, into, doc, depth + 1)
    }
  }
}

/** The cover description's HTML with only what it may have ("" for none: no words and no line). */
export function safeCoverText(html: string | null | undefined): string {
  if (!html) return ''
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out = document.implementation.createHTMLDocument('')
  const root = out.createElement('div')
  rebuildCover(parsed.body, root, out, 0)
  return root.textContent?.trim() || root.querySelector('hr') ? root.innerHTML.trim() : ''
}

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

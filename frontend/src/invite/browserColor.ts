import { themeBarColor } from '@/theme'

/**
 * The phone browser's own bars (the strip behind the clock and, on some phones, the address bar and the
 * bottom bar) take their colour from <meta name="theme-color"> and from the page's background. A guest's
 * invitation paints them in its own colours (PublicInviteView: the cover's colour, then the invitation's
 * background once opened) instead of the app theme's. index.html's boot script does the same before the
 * app has loaded.
 */
const NEUTRAL = '#231a1c'
export const BOOT_NEUTRAL = NEUTRAL

function meta(): HTMLMetaElement | null {
  return document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
}

/** The bars and the page behind everything in `color`. */
export function paintBrowser(color: string): void {
  meta()?.setAttribute('content', color)
  document.documentElement.style.background = color
  document.body.style.background = color
}

/** Back to the app theme's bar colour and backgrounds (leaving the invitation). */
export function restoreBrowser(): void {
  meta()?.setAttribute('content', themeBarColor())
  document.documentElement.style.background = ''
  document.body.style.background = ''
}

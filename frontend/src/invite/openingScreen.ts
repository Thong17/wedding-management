import type { InviteOpening, OpeningScreenKey, PreviewDevice } from './config'

/**
 * Which version of a library opening animation a page plays: the phone's (the animation's own frames and end
 * scene) or a tablet or laptop version (InviteOpening.screens), whichever shape (width ÷ height) is nearest to
 * the invitation's box. Shapes are compared as ratios (a log scale), so a laptop and a tablet held sideways
 * get the laptop version, a tablet held upright the tablet one, and a screen whose version wasn't made gets the
 * nearest one that was.
 */
export type OpeningScreen = PreviewDevice

/** The shapes each version is made for (the editor's hint, and the nearer pick while a version has no size). */
export const SCREEN_SHAPES: Record<OpeningScreen, number> = { phone: 9 / 19.5, tablet: 3 / 4, desktop: 16 / 9 }
export const SCREEN_EXAMPLES: Record<OpeningScreen, [number, number]> = { phone: [1080, 2340], tablet: [1536, 2048], desktop: [1920, 1080] }

const ratioOf = (width: number, height: number, screen: OpeningScreen) => (width > 0 && height > 0 ? width / height : SCREEN_SHAPES[screen])

/** The versions an animation has (the phone's always), each with its shape. */
export function screensOf(opening: InviteOpening): { screen: OpeningScreen; ratio: number }[] {
  const list: { screen: OpeningScreen; ratio: number }[] = [{ screen: 'phone', ratio: ratioOf(opening.width, opening.height, 'phone') }]
  for (const key of ['tablet', 'desktop'] as const) {
    const version = opening.screens?.[key]
    if (version?.frames_url) list.push({ screen: key, ratio: ratioOf(version.width, version.height, key) })
  }
  return list
}

/** The version for a box `width` × `height` (not measured yet: the phone's). */
export function pickScreen(opening: InviteOpening, width: number, height: number): OpeningScreen {
  if (!(width > 0 && height > 0)) return 'phone'
  const box = Math.log(width / height)
  let best: { screen: OpeningScreen; off: number } = { screen: 'phone', off: Infinity }
  for (const { screen, ratio } of screensOf(opening)) {
    const off = Math.abs(box - Math.log(ratio))
    if (off < best.off) best = { screen, off }
  }
  return best.screen
}

/**
 * The animation as that version plays it: its frames, size, idle loop and end scene (a layer it hasn't got is
 * none, not the phone's), with the settings and the decorations' motion of the animation. The phone's, or a
 * version it hasn't got: the animation as it is.
 */
export function forScreen<T extends InviteOpening>(opening: T, screen: OpeningScreen): T {
  const version = screen === 'phone' ? null : opening.screens?.[screen as OpeningScreenKey]
  if (!version?.frames_url) return opening
  return { ...opening, ...version }
}

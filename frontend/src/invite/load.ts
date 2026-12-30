import axios from 'axios'
import { invitesApi } from '@/api/endpoints'
import type { ApiPublicInvite } from '@/api/types'
import { loadBackdropFont, loadFonts } from './fonts'
import { openingLanguage, withDefaults } from './config'
import { frameUrl, lastFrame, loadFrame } from './frames'
import type { FrameSequence } from './frameWindow'
import { forScreen, pickScreen } from './openingScreen'

/**
 * Loading a guest's invitation so it never hangs: the request is retried with a short timeout, the
 * last copy is kept on the phone (shown at once next time while a fresh one is fetched), and fonts and
 * the first pictures are preloaded, each with a time limit, before the cover appears.
 */

const savedKey = (slug: string) => `wms.invite.${slug}`

export function readSaved(slug: string): ApiPublicInvite | null {
  try {
    const raw = localStorage.getItem(savedKey(slug))
    return raw ? (JSON.parse(raw) as ApiPublicInvite) : null
  } catch {
    return null
  }
}

export function save(slug: string, invite: ApiPublicInvite) {
  try {
    localStorage.setItem(savedKey(slug), JSON.stringify(invite))
  } catch {
    // storage full or blocked: the next visit just loads it again
  }
}

export function forget(slug: string) {
  try {
    localStorage.removeItem(savedKey(slug))
  } catch {
    // nothing saved
  }
}

/** A 404 means unknown or unpublished: no point retrying. */
export const isNotFound = (err: unknown) => axios.isAxiosError(err) && err.response?.status === 404

/** The published invitation, retried on network errors and timeouts (not on "not found"). */
export async function fetchInvite(slug: string, { attempts = 3, timeoutMs = 10_000 } = {}): Promise<ApiPublicInvite> {
  let last: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await invitesApi.public(slug, timeoutMs)
    } catch (err) {
      if (isNotFound(err)) throw err
      last = err
      if (i < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)))
    }
  }
  throw last
}

/** Resolves when the picture is downloaded and decoded, or failed, or after `timeoutMs`: never hangs. */
// Kept once loaded (frames.ts loadFrame), so what shows first can draw it at once: the intro's first frame, on its
// canvas, rather than a black screen while its own copy downloads and decodes.
export function preloadImage(url: string, timeoutMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs)
    void loadFrame(url).then(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/**
 * What the cover and the top of the card need, so they appear complete: the fonts, the cover picture,
 * the emblem and the couple photo. The gallery loads later, as guests scroll to it.
 */
export function firstAssets(invite: ApiPublicInvite): { fonts: () => Promise<void>; images: string[]; frames: FrameSequence[] } {
  const config = withDefaults(invite)
  const opening = invite.opening ? forScreen(invite.opening, pickScreen(invite.opening, window.innerWidth, window.innerHeight)) : null
  const url = (id: number | null) => (id != null ? invite.images[String(id)] : undefined)
  const images = [
    config.animation.enabled ? url(config.animation.cover_image) : undefined,
    config.animation.enabled ? url(config.animation.cover_decor) : undefined,
    config.animation.enabled && config.animation.emblem === 'image' ? url(config.animation.emblem_image) : undefined,
    url(config.content.hero_photo),
    // An intro animation: its first frame (the rest load as it plays), its idle loop's first frame, and its end
    // scene: the last frame behind the invitation and the overlay in front of it.
    // The version for this screen's shape (its phone, tablet or laptop frames: invite/openingScreen.ts).
    ...(config.animation.intro != null && opening
      ? [
          opening.frames_url ? frameUrl(opening.frames_url, 0) : undefined,
          opening.idle_frames ? frameUrl(opening.idle_frames.frames_url, 0) : undefined,
          lastFrame(opening) ?? undefined,
          opening.background ?? undefined,
        ]
      : []),
  ].filter((u): u is string => !!u)
  const fonts = async () => {
    // The cover heading's own font in the language it opens in, when it has one (the other language's loads
    // when switched to).
    const language = openingLanguage(config)
    const follows = language === 'km' ? config.design.cover_title_follow_km : config.design.cover_title_follow_en
    const heading = follows ? 'default' : language === 'km' ? config.design.cover_title_font_km : config.design.cover_title_font_en
    await Promise.all([
      loadFonts(config.design.font, 6000),
      heading !== 'default' && heading !== config.design.font ? loadFonts(heading, 6000) : undefined,
      config.content.backdrop_number ? loadBackdropFont(6000) : undefined,
    ])
  }
  // The intro's frames, all of them, and its idle loop's (it plays first): downloaded before the intro shows, so
  // it plays smoothly from the first scroll (the end scene's animated layers come later, once it is open).
  const frames: FrameSequence[] =
    config.animation.intro != null && opening
      ? [
          ...(opening.frames_url ? [{ template: opening.frames_url, count: opening.frame_count }] : []),
          ...(opening.idle_frames ? [{ template: opening.idle_frames.frames_url, count: opening.idle_frames.count, played: true }] : []),
        ]
      : []
  return { fonts, images, frames }
}

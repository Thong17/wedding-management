import type { CoverBox, CoverBoxField, CoverScreens, InviteConfig, InviteLanguage, PreviewDevice } from './config'
import { SCREEN_SHAPES } from './openingScreen'

/**
 * The cover's layout per screen shape. Each item of the cover (the heading, the emblem, the names, the guest lines, the
 * description and "tap to open") has a vertical position (y), a scale (size) and, the description only, a width. The
 * organizer sets them by dragging the items in the designer's preview, for the screen shown there (phone, tablet or
 * desktop): those go in animation.cover_screens and take priority, on that screen, over the cover's own fields
 * (cover_title_y_*, design.cover_names_size_*, ...), which are left exactly as they are: the layout of every screen
 * until changed there, and what an older release shows.
 */

/** Each item's fields and their ranges (as the server's COVER_BOXES): the same units as the field it stands for (the
 * description's width down to 5 %, narrower than its field's 30). */
export const COVER_BOXES: Record<CoverBox, Partial<Record<CoverBoxField, readonly [number, number]>>> = {
  title: { y: [-50, 50], size: [60, 160] },
  emblem: { y: [-50, 50], size: [50, 200] },
  names: { y: [-50, 50], size: [60, 160] },
  guest: { y: [-50, 50], size: [50, 160] },
  desc: { y: [0, 100], size: [10, 48], width: [5, 100] },
  hint: { y: [-50, 50], size: [60, 160] },
}
export const COVER_BOX_ORDER: CoverBox[] = ['title', 'emblem', 'names', 'guest', 'desc', 'hint']

export type CoverLayout = Record<CoverBox, { y: number; size: number; width: number }>

/** The screen a cover of this size is laid out for: the nearest in shape (as the opening's versions are picked). */
export function coverScreen(width: number, height: number): PreviewDevice {
  if (!(width > 0 && height > 0)) return 'phone'
  const box = Math.log(width / height)
  let best: PreviewDevice = 'phone'
  let off = Infinity
  for (const screen of Object.keys(SCREEN_SHAPES) as PreviewDevice[]) {
    const d = Math.abs(box - Math.log(SCREEN_SHAPES[screen]))
    if (d < off) [best, off] = [screen, d]
  }
  return best
}

/** The cover's own fields (or, the emblem and the hint's size having none, today's fixed values), in a language. */
function ownFields(config: InviteConfig, lang: InviteLanguage): CoverLayout {
  const a = config.animation
  const d = config.design
  const km = lang === 'km'
  return {
    title: { y: (km ? a.cover_title_y_km : a.cover_title_y_en) ?? 0, size: (km ? d.cover_title_size_km : d.cover_title_size_en) ?? 100, width: 0 },
    emblem: { y: 0, size: 100, width: 0 },
    names: { y: (km ? a.cover_names_y_km : a.cover_names_y_en) ?? 0, size: (km ? d.cover_names_size_km : d.cover_names_size_en) ?? 100, width: 0 },
    guest: { y: (km ? a.cover_guest_y_km : a.cover_guest_y_en) ?? 0, size: (km ? a.cover_guest_name_size_km : a.cover_guest_name_size_en) ?? 100, width: 0 },
    desc: {
      y: (km ? a.cover_desc_at_km : a.cover_desc_at_en) ?? 62,
      size: (km ? a.cover_desc_px_km : a.cover_desc_px_en) ?? 15,
      width: (km ? a.cover_desc_width_km : a.cover_desc_width_en) ?? 80,
    },
    hint: { y: (km ? a.cover_hint_y_km : a.cover_hint_y_en) ?? 0, size: 100, width: 0 },
  }
}

/** The layout on a screen in a language: the screen's own value where set, else the cover's field. */
export function coverLayout(config: InviteConfig, screen: PreviewDevice, lang: InviteLanguage): CoverLayout {
  const layout = ownFields(config, lang)
  const set = config.animation.cover_screens?.[screen]?.[lang]
  if (set) {
    for (const box of COVER_BOX_ORDER) {
      for (const field of Object.keys(COVER_BOXES[box]) as CoverBoxField[]) {
        const value = set[box]?.[field]
        if (typeof value === 'number' && Number.isFinite(value)) layout[box][field] = value
      }
    }
  }
  return layout
}

/** Clamped to the field's range and rounded (to a whole number). */
export function boxValue(box: CoverBox, field: CoverBoxField, value: number): number {
  const range = COVER_BOXES[box][field]
  if (!range) return value
  return Math.min(range[1], Math.max(range[0], Math.round(value)))
}

/** Set an item's value on a screen, in a language (in cover_screens only: the cover's fields are never changed). */
export function setCoverValue(config: InviteConfig, screen: PreviewDevice, lang: InviteLanguage, box: CoverBox, field: CoverBoxField, value: number) {
  if (!COVER_BOXES[box][field]) return
  const screens: CoverScreens = (config.animation.cover_screens ??= {})
  const item = (((screens[screen] ??= {})[lang] ??= {})[box] ??= {})
  item[field] = boxValue(box, field, value)
}

/** Back to the cover's fields on a screen, in a language: one item, or all of them. */
export function resetCoverLayout(config: InviteConfig, screen: PreviewDevice, lang: InviteLanguage, box?: CoverBox) {
  const screens = config.animation.cover_screens
  const set = screens?.[screen]?.[lang]
  if (!screens || !set) return
  if (box) delete set[box]
  if (!box || !Object.keys(set).length) delete screens[screen]![lang]
  if (!Object.keys(screens[screen]!).length) delete screens[screen]
}

/** Whether a screen has a layout of its own in a language (or one item has). */
export const hasOwnLayout = (config: InviteConfig, screen: PreviewDevice, lang: InviteLanguage, box?: CoverBox) => {
  const set = config.animation.cover_screens?.[screen]?.[lang]
  return !!set && (box ? !!set[box] && Object.keys(set[box]!).length > 0 : Object.keys(set).length > 0)
}

/** A value changed by dragging an item in the designer's preview (InviteCover's `layout`). */
export interface CoverLayoutChange {
  screen: PreviewDevice
  lang: InviteLanguage
  box: CoverBox
  field: CoverBoxField
  value: number
}

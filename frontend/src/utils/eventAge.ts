/**
 * How long ago an event was added (its created_at), for the events list: a filter by age, and an "Added 3
 * months ago" line. Events without a date (the offline cache keeps none) always pass the filter.
 */

const DAY_MS = 86_400_000

/** Whole days since `createdAt` (0 = today), or null when there is no valid date. */
export function eventAgeDays(createdAt: string | undefined | null, now: number): number | null {
  if (!createdAt) return null
  const at = Date.parse(createdAt)
  if (Number.isNaN(at)) return null
  return Math.max(0, Math.floor((now - at) / DAY_MS))
}

export type AgeFilterMode = 'all' | 'within' | 'older'
export interface AgeFilter {
  mode: AgeFilterMode
  /** 1 to 3650. */
  days: number
}
export const AGE_FILTER_DEFAULT: AgeFilter = { mode: 'all', days: 90 }
export const AGE_PRESETS = [30, 90, 180, 365] as const

/** Added within the last `days` days ("within"), or more than `days` days ago ("older"). */
export function matchesAge(createdAt: string | undefined | null, filter: AgeFilter, now: number): boolean {
  if (filter.mode === 'all') return true
  const age = eventAgeDays(createdAt, now)
  if (age === null) return true
  return filter.mode === 'within' ? age <= filter.days : age > filter.days
}

/** "3 months ago", "12 days ago", "today", in `locale` (Khmer or English); '' without a date. */
export function addedAgo(createdAt: string | undefined | null, now: number, locale: string): string {
  const age = eventAgeDays(createdAt, now)
  if (age === null) return ''
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (age < 31) return rtf.format(-age, 'day')
  if (age < 365) return rtf.format(-Math.floor(age / 30), 'month')
  return rtf.format(-Math.floor(age / 365), 'year')
}

/** The filter kept on this device, if any (a convenience: private windows or blocked storage just start over). */
export function readAgeFilter(key: string): AgeFilter {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<AgeFilter> | null
    const mode = saved?.mode
    const days = Number(saved?.days)
    if ((mode === 'all' || mode === 'within' || mode === 'older') && Number.isInteger(days) && days >= 1 && days <= 3650) {
      return { mode, days }
    }
  } catch {
    // no storage: the default
  }
  return { ...AGE_FILTER_DEFAULT }
}

export function saveAgeFilter(key: string, filter: AgeFilter) {
  try {
    localStorage.setItem(key, JSON.stringify(filter))
  } catch {
    // no storage: nothing kept
  }
}

/**
 * How long ago something was sent, for guests ("just now", "5 minutes ago", "yesterday", "3 weeks ago"), in the
 * invitation's language. Past a year: the date itself. '' without a valid date.
 */
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60],
  ['hour', 60 * 60],
  ['day', 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['month', 30 * 24 * 60 * 60],
]

export function timeAgo(iso: string, now: number, language: 'km' | 'en'): string {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  const locale = language === 'km' ? 'km-KH' : 'en'
  const seconds = Math.max(0, (now - at) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (seconds < 60) return rtf.format(0, 'second') // "now"
  if (seconds >= 365 * 24 * 60 * 60) return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(at)
  // The largest unit it is at least one of.
  let [unit, size] = UNITS[0]
  for (const [u, s] of UNITS) if (seconds >= s) [unit, size] = [u, s]
  return rtf.format(-Math.floor(seconds / size), unit)
}

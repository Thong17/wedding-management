import { describe, expect, it } from 'vitest'
import { addedAgo, eventAgeDays, matchesAge } from '@/utils/eventAge'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString()

describe('event age', () => {
  it('counts whole days since the event was added', () => {
    expect(eventAgeDays(daysAgo(0), NOW)).toBe(0)
    expect(eventAgeDays(daysAgo(90), NOW)).toBe(90)
    expect(eventAgeDays(undefined, NOW)).toBeNull()
    expect(eventAgeDays('not a date', NOW)).toBeNull()
  })

  it('filters within / more than N days, edges included the right way', () => {
    const within90 = { mode: 'within', days: 90 } as const
    const older90 = { mode: 'older', days: 90 } as const
    expect(matchesAge(daysAgo(90), within90, NOW)).toBe(true)
    expect(matchesAge(daysAgo(91), within90, NOW)).toBe(false)
    expect(matchesAge(daysAgo(90), older90, NOW)).toBe(false)
    expect(matchesAge(daysAgo(91), older90, NOW)).toBe(true)
    expect(matchesAge(daysAgo(500), { mode: 'all', days: 90 }, NOW)).toBe(true)
    // No date (offline cache): always shown.
    expect(matchesAge(undefined, older90, NOW)).toBe(true)
  })

  it('says how long ago, in days, months or years', () => {
    expect(addedAgo(daysAgo(0), NOW, 'en')).toBe('today')
    expect(addedAgo(daysAgo(12), NOW, 'en')).toBe('12 days ago')
    expect(addedAgo(daysAgo(95), NOW, 'en')).toBe('3 months ago')
    expect(addedAgo(daysAgo(800), NOW, 'en')).toBe('2 years ago')
    expect(addedAgo(undefined, NOW, 'en')).toBe('')
  })
})

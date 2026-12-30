import { describe, expect, it } from 'vitest'
import { contrastOn, defaultConfig, initials, particleColor, particleCount, particleKinds, particleScale, viewIn, withDefaults } from '@/invite/config'
import { formatInviteDate, formatInviteTime, inviteLabels } from '@/invite/labels'

describe('invite config', () => {
  it('sizes the cover names like the card names in designs from before they were separate', () => {
    expect(withDefaults({ design: { names_size: 130 } } as never).design).toMatchObject({ names_size: 130, cover_names_size: 130 })
    expect(withDefaults({ design: { names_size: 130, cover_names_size: 90 } } as never).design).toMatchObject({ cover_names_size: 90 })
    expect(withDefaults({}).design.cover_names_size).toBe(100)
  })

  it('sizes the cover names and the guest name per language, an older design keeping its one size in both', () => {
    const own = withDefaults({ design: { cover_names_size_km: 130, cover_names_size_en: 80 }, animation: { cover_guest_name_size_km: 150, cover_guest_name_size_en: 60 } } as never)
    expect(own.design).toMatchObject({ cover_names_size_km: 130, cover_names_size_en: 80 })
    expect(own.animation).toMatchObject({ cover_guest_name_size_km: 150, cover_guest_name_size_en: 60 })
    const older = withDefaults({ design: { cover_names_size: 90 }, animation: { cover_guest_name_size: 120 } } as never)
    expect(older.design).toMatchObject({ cover_names_size: 90, cover_names_size_km: 90, cover_names_size_en: 90 })
    expect(older.animation).toMatchObject({ cover_guest_name_size: 120, cover_guest_name_size_km: 120, cover_guest_name_size_en: 120 })
    const oldest = withDefaults({ design: { names_size: 130 }, animation: { cover_guest_card: 4, cover_guest_card_size: 60 } } as never)
    expect(oldest.design).toMatchObject({ cover_names_size_km: 130, cover_names_size_en: 130 })
    expect(oldest.animation).toMatchObject({ cover_guest_name_size_km: 75, cover_guest_name_size_en: 75 })
  })

  it('keeps the usual space at the top and bottom of the invitation in older designs', () => {
    expect(withDefaults({}).design).toMatchObject({ space_top_px: null, space_bottom: 100 })
    expect(withDefaults({ design: { space_top_px: 100, space_bottom: 250 } } as never).design).toMatchObject({ space_top_px: 100, space_bottom: 250 })
  })

  it('keeps the text entrance as before and no intro animation in older designs', () => {
    expect(withDefaults({}).design).toMatchObject({ reveal_effect: 'fade_up', reveal_sequence: true })
    expect(withDefaults({}).animation.intro).toBeNull()
    const chosen = withDefaults({ animation: { style: 'envelope', intro: 3 }, design: { reveal_effect: 'scale', reveal_sequence: false } } as never)
    expect([chosen.animation.style, chosen.animation.intro, chosen.animation.enabled, chosen.design.reveal_effect, chosen.design.reveal_sequence]).toEqual(['envelope', 3, true, 'scale', false])
  })

  it('keeps the frame and shade over an older design’s cover picture, not a new one’s', () => {
    expect(defaultConfig().animation.cover_frame).toBe(false)
    expect(withDefaults({ animation: { style: 'envelope' } } as never).animation.cover_frame).toBe(true)
    expect(withDefaults({ animation: { cover_frame: false } } as never).animation.cover_frame).toBe(false)
  })

  it('makes an old library opening style the intro animation, with no cover', () => {
    const old = withDefaults({ animation: { enabled: true, style: 'sequence', sequence: 3 } } as never).animation
    expect([old.style, old.enabled, old.intro, 'sequence' in old]).toEqual(['gatefold', false, 3, false])
    // Turned off, it never played: still nothing.
    const off = withDefaults({ animation: { enabled: false, style: 'sequence', sequence: 3 } } as never).animation
    expect([off.enabled, off.intro]).toEqual([false, null])
    // Another style kept the id only for switching back: no intro.
    const kept = withDefaults({ animation: { style: 'fade', sequence: 3 } } as never).animation
    expect([kept.style, kept.enabled, kept.intro, 'sequence' in kept]).toEqual(['fade', true, null, false])
  })

  it('shows the cover guest lines unless turned off (older designs included)', () => {
    expect(withDefaults({}).animation.cover_guest).toBe(true)
    expect(withDefaults({ animation: { cover_guest: false } } as never).animation.cover_guest).toBe(false)
  })

  it('sizes the guest name on its own, keeping older designs’ names on a card the size they were', () => {
    expect(withDefaults({}).animation).toMatchObject({ cover_guest_name_size: 100, cover_guest_name_y: 0 })
    expect(withDefaults({ animation: { cover_guest_card: 4, cover_guest_card_size: 60 } } as never).animation.cover_guest_name_size).toBe(75)
    expect(withDefaults({ animation: { cover_guest_card: 4 } } as never).animation.cover_guest_name_size).toBe(100)
    expect(withDefaults({ animation: { cover_guest_card_size: 60 } } as never).animation.cover_guest_name_size).toBe(100)
    expect(withDefaults({ animation: { cover_guest_card: 4, cover_guest_card_size: 60, cover_guest_name_size: 120 } } as never).animation.cover_guest_name_size).toBe(120)
  })

  it('keeps the cover heading as before unless changed, and does not borrow its words from the other language', () => {
    expect(withDefaults({}).design).toMatchObject({ cover_title_size_km: 100, cover_title_size_en: 100, cover_title_font_km: 'default', cover_title_font_en: 'default' })
    const config = defaultConfig()
    config.content.text.km.cover_title = 'លិខិតអញ្ជើញ'
    expect(viewIn(config, 'km').cover_title).toBe('លិខិតអញ្ជើញ')
    expect(viewIn(config, 'en').cover_title).toBe('') // English shows its own default label instead
  })

  it('has no backdrop number unless one is set (older designs included)', () => {
    expect(withDefaults({ content: {} } as never).content).toMatchObject({ backdrop_number: '', backdrop_suffix: '' })
    expect(withDefaults({ content: { backdrop_number: '10', backdrop_suffix: 'th' } } as never).content).toMatchObject({
      backdrop_number: '10',
      backdrop_suffix: 'th',
    })
  })

  it('fills sections and keys a stored design is missing', () => {
    const config = withDefaults({ design: { background: '#000000' } } as never)
    expect(config.design.background).toBe('#000000')
    expect(config.design.font).toBe('classic')
    expect(config.animation.style).toBe('gatefold')
    expect(config.content.gallery).toEqual([])
  })

  it('keeps the moments ornate in designs from before they had their own area', () => {
    // Before version 3, "programme" covered the programme's frame and its moments.
    const old = (version: number | undefined, areas: string[]) => withDefaults({ version, design: { ornate_frames: areas } } as never).design.ornate_frames
    expect(old(2, ['names', 'programme', 'gifts'])).toEqual(['names', 'countdown', 'programme', 'moments', 'gifts'])
    expect(old(undefined, ['programme'])).toEqual(['programme', 'moments'])
    expect(old(2, ['gifts'])).toEqual(['gifts'])
    expect(old(3, ['programme'])).toEqual(['programme'])
    expect(withDefaults({ version: 2 } as never).design.ornate_frames).toContain('moments')
  })

  it('keeps the countdown ornate with the names in designs from before it had its own area', () => {
    // Before version 4, the countdown's boxes were ornate with the names.
    const old = (version: number | undefined, areas: string[]) => withDefaults({ version, design: { ornate_frames: areas } } as never).design.ornate_frames
    expect(old(3, ['names', 'gifts'])).toEqual(['names', 'countdown', 'gifts'])
    expect(old(3, ['gifts'])).toEqual(['gifts'])
    expect(old(4, ['names'])).toEqual(['names']) // today's designs keep what they chose
    expect(defaultConfig().design.ornate_frames).toContain('countdown')
  })

  it("shows the event's own date and venue", () => {
    const config = defaultConfig()
    const event = { date: '2026-12-12', venue: 'Sokha Hotel' }
    expect(viewIn(config, 'km', event)).toMatchObject({ date: '2026-12-12', venue: 'Sokha Hotel', language: 'km' })
    expect(viewIn(config, 'km', null)).toMatchObject({ date: '', venue: '' })
  })

  it('shows the words in the language asked for, borrowing names, places and the message when blank', () => {
    const config = defaultConfig()
    Object.assign(config.content.text.km, { partner1: 'សុខា', title: 'សិរីមង្គល' })
    Object.assign(config.content.text.en, { partner1: 'Sokha', message: 'Welcome' })
    // A blank English title stays blank: the card shows the English default wording, not the Khmer title.
    expect(viewIn(config, 'en')).toMatchObject({ partner1: 'Sokha', title: '', message: 'Welcome', language: 'en' })
    expect(viewIn(config, 'km')).toMatchObject({ partner1: 'សុខា', title: 'សិរីមង្គល', message: 'Welcome' })
  })

  it('shows the programme in the language asked for, borrowing blank words', () => {
    const config = defaultConfig()
    config.content.timeline = [
      {
        date: '',
        maps_url: 'https://maps.app.goo.gl/a',
        text: { km: { title: 'ពេលព្រឹក', place: '', address: '' }, en: { title: '', place: 'Home', address: '' } },
        items: [{ time: '06:30', text: { km: { title: 'ភ្ញៀវមកដល់' }, en: { title: 'Guests arrive' } } }],
      },
    ]
    expect(viewIn(config, 'en').timeline).toEqual([
      {
        date: '',
        maps_url: 'https://maps.app.goo.gl/a',
        title: 'ពេលព្រឹក',
        place: 'Home',
        address: '',
        items: [{ time: '06:30', title: 'Guests arrive' }],
      },
    ])
    expect(viewIn(config, 'km').timeline[0]).toMatchObject({ title: 'ពេលព្រឹក', place: 'Home', items: [{ title: 'ភ្ញៀវមកដល់' }] })
  })

  it('reads a design from before bilingual words in the new shape', () => {
    const old = { content: { language: 'en', title: 'Old title', partner1: 'Sokha', venue: 'Old hall', date: '2026-12-12' } }
    const config = withDefaults(old as never)
    expect(config.content.text.en).toEqual({ title: 'Old title', partner1: 'Sokha', partner2: '', greeting: '', message: '', thanks: '', apology: '', cover_title: '', cover_description: '' })
    expect(config.content.text.km.title).toBe('')
    // Fields the editor no longer has (date, venue: now in the programme) are left out.
    expect(Object.keys(config.content).sort()).toEqual(['backdrop_number', 'backdrop_suffix', 'bank_qrs', 'gallery', 'hero_photo', 'language', 'language_lock', 'text', 'timeline'])
    expect(config.audio).toEqual({ music: 'musicbox', music_file: null, volume: 60, open_sound: true })
  })

  it('takes initials for the monogram, Khmer names included', () => {
    expect(initials({ partner1: 'sokha', partner2: 'Dara' })).toEqual(['S', 'D'])
    expect(initials({ partner1: 'សុខា', partner2: '' })).toEqual(['ស', ''])
    // A birthday's second line is a milestone, not a name.
    expect(initials({ partner1: 'Bopha', partner2: '1st birthday' }, 'birthday')).toEqual(['B', ''])
  })

  it('picks readable text on light and dark covers', () => {
    expect(contrastOn('#fbf6ee')).toBe('#2b1418')
    expect(contrastOn('#6e1423')).toBe('#fbf3e4')
  })
})

describe('invite particles', () => {
  it('keeps their old look by default: sparks, or confetti with the Gala frames, as many and as big', () => {
    const config = withDefaults({})
    expect(particleKinds(config)).toEqual(['glow'])
    config.design.ornate_style = 'gala'
    expect(particleKinds(config)).toEqual(['confetti'])
    expect(particleColor(config, '#f0d488')).toBe('#f0d488')
    expect(particleCount(config, 60)).toBe(60)
    expect(particleScale(config, 1.6)).toBe(1.6)
  })
  it('uses the organizer\'s shapes, colour, amount and size', () => {
    const config = withDefaults({})
    config.design.ornate_style = 'gala'
    Object.assign(config.animation, { particle_styles: ['petals', 'stars'], particle_color: '#f4c2d7', particle_amount: 150, particle_size: 200 })
    expect(particleKinds(config)).toEqual(['petals', 'stars'])
    expect(particleColor(config, '#f0d488')).toBe('#f4c2d7')
    expect(particleCount(config, 60)).toBe(90)
    expect(particleScale(config, 1.6)).toBe(3.2)
  })
})

describe('invite dates and times', () => {
  it('writes Khmer dates and times itself, with Khmer numerals', () => {
    expect(formatInviteDate('2026-12-12', 'km')).toBe('ថ្ងៃសៅរ៍ ទី១២ ខែធ្នូ ឆ្នាំ២០២៦')
    expect(formatInviteTime('17:30', 'km')).toBe('ម៉ោង ៥:៣០ ល្ងាច')
    expect(formatInviteTime('09:05', 'km')).toBe('ម៉ោង ៩:០៥ ព្រឹក')
  })

  it('formats English dates and times', () => {
    expect(formatInviteDate('2026-12-12', 'en')).toBe('Saturday, 12 December 2026')
    expect(formatInviteTime('17:30', 'en')).toBe('5:30 PM')
  })

  it('shows nothing for blank values', () => {
    expect(formatInviteDate('', 'en')).toBe('')
    expect(formatInviteTime('', 'km')).toBe('')
  })
})

describe('invite labels', () => {
  it('words a birthday as a birthday and shares the rest with the wedding', () => {
    const wedding = inviteLabels('en')
    const birthday = inviteLabels('en', 'birthday')
    expect(wedding.invitation).toBe('Wedding invitation')
    expect(birthday.invitation).toBe('Birthday invitation')
    expect(birthday.gift).toBe('Birthday gift')
    expect(birthday.date).toBe(wedding.date)
    expect(inviteLabels('km', 'birthday').defaultTitle).toBe('ពិធីជប់លៀងខួបកំណើត')
    expect(inviteLabels('km', 'classic')).toBe(inviteLabels('km'))
    expect(inviteLabels('en', 'party').invitation).toBe('Party invitation')
    expect(inviteLabels('en', 'party').date).toBe(wedding.date)
    // A party's subtitle ("10th Anniversary Gala") is not a second name.
    expect(initials({ partner1: 'Single Party 2026', partner2: '10th Anniversary Gala' }, 'party')).toEqual(['S', ''])
  })
})

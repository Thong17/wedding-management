import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import InvitationView from '@/components/invite/InvitationView.vue'
import { InviteAudio } from '@/invite/audio'
import { defaultConfig } from '@/invite/config'

// Fonts are files the test environment can't load: report them ready at once.
vi.mock('@/invite/fonts', async (original) => ({
  ...(await original<typeof import('@/invite/fonts')>()),
  loadFonts: () => Promise.resolve(),
}))

function config() {
  const c = defaultConfig()
  c.content.language = 'en'
  Object.assign(c.content.text.en, { partner1: 'Sokha', partner2: 'Dara' })
  Object.assign(c.content.text.km, { partner1: 'សុខា', partner2: 'តារា', title: 'សិរីមង្គលអាពាហ៍ពិពាហ៍' })
  return c
}
const event = { date: '2026-12-12', venue: 'Sokha Hotel' }

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('InvitationView', () => {
  it('shows the cover first, opens on a tap, then shows the invitation', async () => {
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event } })
    await flushPromises() // fonts ready
    const cover = wrapper.get('.cover')
    // The names, stacked: groom, &, bride.
    expect(cover.findAll('.names').at(0)?.findAll('span').map((s) => s.text())).toEqual(['Sokha', '&', 'Dara'])
    expect(cover.attributes('aria-label')).toBe('Tap to open the invitation')
    expect(wrapper.get('.stage').classes()).toContain('hidden')

    await cover.trigger('click')
    expect(wrapper.get('.cover').classes()).toContain('opening')
    vi.advanceTimersByTime(2600)
    await nextTick()

    expect(wrapper.get<HTMLElement>('.cover').element.style.display).toBe('none') // hidden once open, not removed (onWheel)
    expect(wrapper.emitted('opened')).toHaveLength(1)
    const card = wrapper.get('.invite-card')
    expect(card.text()).toContain('The Wedding Celebration') // default title while blank
    expect(card.text()).toContain('Saturday, 12 December 2026') // the event's date
    expect(card.text()).toContain('Sokha Hotel') // the event's venue
  })

  it('keeps the usual space at the top of the invitation until the design sets one', () => {
    expect(mount(InvitationView, { props: { config: config(), images: {}, event } }).find('.scroll').attributes('style') ?? '').not.toContain('--space-top')
  })

  it('sets the space at the top and bottom of the invitation from the design', () => {
    const c = config()
    c.design.space_top_px = 100
    c.design.space_bottom = 250
    const style = mount(InvitationView, { props: { config: c, images: {}, event } }).find('.scroll').attributes('style')
    expect(style).toContain('--space-top: 100px')
    expect(style).toContain('--space-bottom: 2.5')
  })

  it('switches between English and Khmer with the language button', async () => {
    const c = config()
    c.animation.enabled = false
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.get('.invite-card').text()).toContain('Sokha')
    const lang = wrapper.get('button.lang')
    expect(lang.text()).toBe('ខ្មែរ')
    await lang.trigger('click')
    expect(wrapper.get('.invite-card').text()).toContain('សុខា')
    expect(wrapper.get('.invite-card').text()).toContain('ថ្ងៃសៅរ៍ ទី១២ ខែធ្នូ ឆ្នាំ២០២៦')
    expect(wrapper.get('.invitation').attributes('lang')).toBe('km')
    expect(wrapper.get('button.lang').text()).toBe('EN')
  })

  it('locks the cover and the opened invitation each to its own language', async () => {
    const c = config() // opens in English
    c.animation.cover_language_lock = 'km'
    c.content.language_lock = 'en'
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.find('button.lang').exists()).toBe(false) // the cover is locked
    expect(wrapper.get('.invitation').attributes('lang')).toBe('km')
    expect(wrapper.get('.cover .names').text()).toContain('សុខា')
    expect(wrapper.get('.invite-card').text()).toContain('Sokha') // under the cover, already in its own
    await wrapper.get('.cover').trigger('click')
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(wrapper.get('.invitation').attributes('lang')).toBe('en')
    expect(wrapper.get('.invite-card').text()).toContain('Sokha')
    expect(wrapper.find('button.lang').exists()).toBe(false) // the invitation is locked too
    // The designer's preview (the language being written given) follows the invitation's lock.
    const preview = mount(InvitationView, { props: { config: c, images: {}, event, language: 'km', startOpen: true } })
    expect(preview.get('.invite-card').text()).toContain('Sokha')
  })

  it('with only the cover locked, guests switch once it is open', async () => {
    const c = config()
    c.animation.cover_language_lock = 'km'
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.find('button.lang').exists()).toBe(false)
    expect(wrapper.get('.cover .names').text()).toContain('សុខា')
    await wrapper.get('.cover').trigger('click')
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(wrapper.get('.invite-card').text()).toContain('Sokha') // the language it opens in
    await wrapper.get('button.lang').trigger('click')
    expect(wrapper.get('.invite-card').text()).toContain('សុខា')
  })

  it('with only the opened invitation locked, guests switch the cover alone', async () => {
    const c = config()
    c.content.language_lock = 'km'
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.get('.cover .names').text()).toContain('Sokha')
    await wrapper.get('button.lang').trigger('click')
    expect(wrapper.get('.cover .names').text()).toContain('សុខា')
    await wrapper.get('button.lang').trigger('click')
    await wrapper.get('.cover').trigger('click')
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(wrapper.get('.invite-card').text()).toContain('សុខា')
    expect(wrapper.find('button.lang').exists()).toBe(false)
  })

  it('without the cover that opens, the cover lock does nothing and the invitation lock still holds', () => {
    const c = config()
    c.animation.enabled = false
    c.animation.cover_language_lock = 'km'
    const free = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(free.find('button.lang').exists()).toBe(true)
    expect(free.get('.invitation').attributes('lang')).toBe('en')
    c.content.language_lock = 'km'
    const locked = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(locked.find('button.lang').exists()).toBe(false)
    expect(locked.get('.invite-card').text()).toContain('សុខា')
  })

  it('has a sound button unless the design has no sound at all', async () => {
    const c = config()
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    const sound = wrapper.find('button[aria-pressed]')
    expect(sound.exists()).toBe(true)
    expect(sound.attributes('aria-label')).toBe('Turn sound off')
    await sound.trigger('click') // no audio in the test browser: just the switch
    expect(wrapper.get('button[aria-pressed]').attributes('aria-label')).toBe('Turn sound on')
    expect(localStorage.getItem('wms.inviteSound')).toBe('off')
    localStorage.removeItem('wms.inviteSound')

    const silent = config()
    silent.audio.music = 'none'
    silent.audio.open_sound = false
    expect(mount(InvitationView, { props: { config: silent, images: {}, event } }).find('button[aria-pressed]').exists()).toBe(false)
  })

  it('readies the sound at the end of a touch before it opens (a scroll intro starts the music from a scroll)', async () => {
    const unlock = vi.spyOn(InviteAudio.prototype, 'unlock').mockImplementation(() => {})
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event }, attachTo: document.body })
    await flushPromises()
    expect(unlock).toHaveBeenCalledTimes(1) // asked at once (a site allowed sound plays without a tap)
    wrapper.element.dispatchEvent(new Event('touchend', { bubbles: true }))
    expect(unlock).toHaveBeenCalledTimes(2)
    const silent = config()
    silent.audio.music = 'none'
    silent.audio.open_sound = false
    const quiet = mount(InvitationView, { props: { config: silent, images: {}, event }, attachTo: document.body })
    quiet.element.dispatchEvent(new Event('touchend', { bubbles: true }))
    expect(unlock).toHaveBeenCalledTimes(2) // no sound to ready
    wrapper.unmount()
    quiet.unmount()
  })

  it('shows the sound off while the browser holds it back (an iPhone, until a tap), and on once it plays', async () => {
    // An audio engine that starts held back, and plays once resumed within a tap.
    let tapping = false
    class HeldBack extends EventTarget {
      state = 'suspended'
      currentTime = 0
      destination = {}
      createGain = () => ({ gain: new Proxy({ value: 0 } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => {}) }), connect: (n: unknown) => n })
      createDelay = () => ({ delayTime: { value: 0 }, connect: (n: unknown) => n })
      createBiquadFilter = () => ({ type: '', frequency: { value: 0 }, connect: (n: unknown) => n })
      resume() {
        if (!tapping) return Promise.resolve() // still held back
        this.state = 'running'
        this.dispatchEvent(new Event('statechange'))
        return Promise.resolve()
      }
      suspend = () => Promise.resolve()
      close = () => Promise.resolve()
    }
    vi.stubGlobal('AudioContext', HeldBack)
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event } })
    await flushPromises()
    const button = () => wrapper.get('button[aria-pressed]')
    expect(button().attributes('aria-label')).toBe('Turn sound on') // nothing may play yet
    tapping = true
    await button().trigger('click') // the tap lets it play
    expect(button().attributes('aria-label')).toBe('Turn sound off')
    expect(localStorage.getItem('wms.inviteSound')).toBeNull() // the guest's choice unchanged: still on
    await button().trigger('click') // now really off
    expect(button().attributes('aria-label')).toBe('Turn sound on')
    localStorage.removeItem('wms.inviteSound')
    wrapper.unmount()

    // The guest allows the site sound (the browser's setting): it plays at once, the button on without a tap.
    class Allowed extends HeldBack {
      constructor() {
        super()
        this.state = 'running'
      }
    }
    vi.stubGlobal('AudioContext', Allowed)
    const allowed = mount(InvitationView, { props: { config: config(), images: {}, event } })
    await flushPromises()
    expect(allowed.get('button[aria-pressed]').attributes('aria-label')).toBe('Turn sound off')
    allowed.unmount()
    vi.unstubAllGlobals()
  })

  it('shows the programme by part of the day, each with its place and map, then its numbered moments', () => {
    const c = config()
    c.animation.enabled = false
    const moment = (time: string, title: string) => ({ time, text: { km: { title: '' }, en: { title } } })
    const part = (title: string, date: string, place: string, maps_url: string, items: ReturnType<typeof moment>[]) => ({
      date,
      maps_url,
      text: { km: { title: '', place: '', address: '' }, en: { title, place, address: '' } },
      items,
    })
    c.content.timeline = [
      part('Morning', '2026-12-12', "Bride's home", 'https://maps.app.goo.gl/home', [moment('06:30', 'Guests arrive'), moment('07:00', 'Start')]),
      part('Evening', '2026-12-12', 'Sokha Hotel', '', [moment('17:00', 'Guests arrive')]),
    ]
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    const parts = wrapper.findAll('.part')
    expect(parts.map((p) => p.get('.part-title').text())).toEqual(['Morning', 'Evening'])
    expect(parts[0].get('.day').text()).toBe('Saturday, 12 December 2026')
    expect(parts[0].get('.part-place').text()).toContain("Bride's home")
    // A real map below each part's route: from the link when there is one, else the place's name.
    expect(parts[0].get('a.map').attributes('href')).toBe('https://maps.app.goo.gl/home')
    expect(parts[1].get('a.map').attributes('href')).toBe('https://www.google.com/maps/search/?api=1&query=Sokha%20Hotel')
    expect(parts[1].get('a.map iframe').attributes('src')).toBe('https://maps.google.com/maps?q=Sokha%20Hotel&z=15&output=embed')
    const html = parts[0].html()
    expect(html.indexOf('class="road')).toBeLessThan(html.indexOf('class="map'))
    const first = parts[0].findAll('.moment')
    expect(first.map((m) => [m.get('.dot').text(), m.get('.when').text(), m.get('.moment-title').text()])).toEqual([
      ['1', '6:30 AM', 'Guests arrive'],
      ['2', '7:00 AM', 'Start'],
    ])
    expect(parts[1].findAll('.moment').map((m) => m.get('.when').text())).toEqual(['5:00 PM'])
    // Without IntersectionObserver (this test browser) every part is simply shown.
    expect(wrapper.findAll('.reveal').every((el) => el.classes().includes('shown'))).toBe(true)
  })

  function withBankQrs() {
    const c = config()
    c.animation.enabled = false
    c.content.text.en.message = 'Your presence is the greatest gift.'
    c.content.bank_qrs = [{ image: 7, label: 'ABA · Sokha' }, { image: 8, label: '' }]
    const images = { '7': 'http://x/aba.png', '8': 'http://x/acleda.png' }
    return mount(InvitationView, { props: { config: c, images, event }, attachTo: document.body })
  }

  it('shows the bank QR codes below the message', () => {
    const wrapper = withBankQrs()
    const gift = wrapper.get('.gift')
    expect(gift.get('h2').text()).toBe('Wedding gift')
    const codes = gift.findAll('button.bank-qr')
    expect(codes.map((b) => b.get('img').attributes('src'))).toEqual(['http://x/aba.png', 'http://x/acleda.png'])
    expect(codes.map((b) => (b.find('.bank-label').exists() ? b.get('.bank-label').text() : ''))).toEqual(['ABA · Sokha', ''])
    // Right after the message.
    const html = wrapper.html()
    expect(html.indexOf('greatest gift')).toBeLessThan(html.indexOf('class="gift"'))
    wrapper.unmount()
  })

  it('opens a QR code in a dialog with its name, a reminder to check it, and saving', async () => {
    const wrapper = withBankQrs()
    await wrapper.findAll('button.bank-qr')[0].trigger('click')
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.get('#qr-dialog-name').text()).toBe('ABA · Sokha')
    expect(dialog.get('.qr-image img').attributes('src')).toBe('http://x/aba.png')
    expect(dialog.get('.qr-note').text()).toContain('make sure the account name shown in your banking app is “ABA · Sokha”')

    // Saving: the picture as a file, through the share sheet where the phone has one.
    vi.useRealTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Blob(['png'], { type: 'image/png' })))
    const share = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { canShare: () => true, share })
    await dialog.get('.qr-btn.primary').trigger('click')
    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    const shared = share.mock.calls[0][0] as { files: File[] }
    expect(fetchMock).toHaveBeenCalledWith('http://x/aba.png')
    expect(shared.files[0].name).toBe('ABA · Sokha.png')
    await vi.waitFor(() => expect(wrapper.get('.qr-btn.primary').text()).toBe('Saved'))

    await wrapper.get('.qr-backdrop').trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    delete (navigator as unknown as { canShare?: unknown }).canShare
    delete (navigator as unknown as { share?: unknown }).share
    wrapper.unmount()
  })

  function withProtectedQr() {
    const c = config()
    c.animation.enabled = false
    c.content.bank_qrs = [{ qr: 5, label: 'ABA' }]
    const bankQrFiles = { '5': { url: 'http://x/api/bank-qrs/5:sig/', account_name: 'SOKHA CHAN' } }
    return mount(InvitationView, { props: { config: c, images: {}, bankQrFiles, event }, attachTo: document.body })
  }

  it('shows a protected code from its checked link, with the account holder named in the code', async () => {
    const wrapper = withProtectedQr()
    const code = wrapper.get('button.bank-qr')
    expect(code.get('img').attributes('src')).toBe('http://x/api/bank-qrs/5:sig/')
    expect(code.get('.bank-account').text()).toBe('SOKHA CHAN')
    await code.trigger('click')
    // The name to check in the banking app is the one inside the code, not just the label.
    expect(wrapper.get('.qr-note').text()).toContain('is “SOKHA CHAN”')
    wrapper.unmount()
  })

  it('does not call a code invalid when its picture fails to load but the server accepts it', async () => {
    const wrapper = withProtectedQr()
    vi.useRealTimers()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Blob(['png']), { status: 200 }))
    await wrapper.get('button.bank-qr img').trigger('error') // e.g. a network hiccup, or the browser blocking it
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith('http://x/api/bank-qrs/5:sig/', { cache: 'no-store' }))
    await flushPromises()
    expect(wrapper.find('.bank-invalid').exists()).toBe(false)
    wrapper.unmount()
  })

  it('warns instead of showing a protected code the server refused', async () => {
    const wrapper = withProtectedQr()
    vi.useRealTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":"bank_qr_invalid"}', { status: 409 }))
    await wrapper.get('button.bank-qr img').trigger('error') // the server answered 409: the picture was changed
    await vi.waitFor(() => expect(wrapper.find('.bank-invalid').exists()).toBe(true))
    const code = wrapper.get('button.bank-qr')
    expect(code.find('img').exists()).toBe(false)
    expect(code.get('.bank-invalid').text()).toContain('could not be verified')
    expect(code.attributes('disabled')).toBeDefined()
    expect(code.find('.bank-account').exists()).toBe(false)
    wrapper.unmount()
  })

  it('never saves a protected code the server refuses when the dialog fetches it', async () => {
    const wrapper = withProtectedQr()
    await wrapper.get('button.bank-qr').trigger('click')
    vi.useRealTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":"bank_qr_invalid"}', { status: 409 }))
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    await wrapper.get('.qr-btn.primary').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.qr-invalid').exists()).toBe(true))
    expect(wrapper.find('.qr-image').exists()).toBe(false)
    expect(wrapper.find('.qr-btn.primary').exists()).toBe(false)
    expect(open).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('asks to check the account name even when the code has no label, and downloads where sharing is missing', async () => {
    const wrapper = withBankQrs()
    await wrapper.findAll('button.bank-qr')[1].trigger('click')
    expect(wrapper.get('#qr-dialog-name').text()).toBe('Wedding gift')
    expect(wrapper.get('.qr-note').text()).toContain('check that the account name shown in your banking app is correct')
    vi.useRealTimers()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Blob(['png'], { type: 'image/png' })))
    URL.createObjectURL = vi.fn(() => 'blob:qr')
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await wrapper.get('.qr-btn.primary').trigger('click')
    await vi.waitFor(() => expect(click).toHaveBeenCalled())
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('bank-qr.png')
    wrapper.unmount()
  })

  it('opens with the keyboard too', async () => {
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event } })
    await wrapper.get('.cover').trigger('keydown', { key: 'Enter' })
    expect(wrapper.get('.cover').classes()).toContain('opening')
  })

  it('goes straight to the invitation when the opening is turned off', () => {
    const c = config()
    c.animation.enabled = false
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.find('.cover').exists()).toBe(false)
    expect(wrapper.get('.invite-card').text()).toContain('Sokha')
  })

  it('closes with the opening played backwards, and keeps the same particles over the cover, then behind the card', async () => {
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event } })
    await flushPromises()
    expect(wrapper.find('.cover canvas').exists()).toBe(false) // no particles of its own
    const particles = wrapper.get('.ambient').element
    expect(wrapper.get('.ambient').classes()).toContain('over')
    await wrapper.get('.cover').trigger('click')
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(wrapper.get('.ambient').element).toBe(particles) // the same ones, not started again
    expect(wrapper.get('.ambient').classes()).not.toContain('over')

    await wrapper.get('button.close').trigger('click')
    expect(wrapper.get('.cover').classes()).toContain('closing')
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(wrapper.emitted('closed')).toHaveLength(1)
    expect(wrapper.get('.cover').classes()).not.toContain('closing') // back on the cover, ready to open again
    expect(wrapper.find('button.close').exists()).toBe(false)
  })

  it("brings the intro's decorations in with the invitation, and sends them out as the cover closes over it", async () => {
    const c = config()
    c.animation.intro = 7
    const frames = { frames_url: '/media/openings/x/left-ab-f{n}.webp', count: 3, durations: [40, 40, 40], loops: 0, smooth: false }
    const opening = {
      id: 7, name: 'Curtain', playback: 'autoplay' as const, fps: 30, scroll_screens: 3, frame_count: 2, width: 9, height: 16,
      frames_url: '/media/openings/x/f{n}.webp', background: null, left: '/media/l.webp', right: '/media/r.webp',
      left_frames: frames, right_frames: null,
      left_motion: { enter: 'slide' as const, exit: 'fade' as const },
    }
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening }, startOpen: true } })
    await flushPromises()
    const scene = () => wrapper.get('.scene-front')
    expect(scene().classes()).toContain('decor-in')
    // The left one is an animation, played as its frames; the right one a still picture.
    const left = wrapper.getComponent({ name: 'InviteDecor' })
    expect(left.props('playing')).toBe(true)
    expect(left.props('poster')).toBe('/media/l.webp')
    expect(wrapper.get('img.scene-decor.right').classes()).toEqual(expect.arrayContaining(['enter-fade', 'exit-fade']))
    expect(wrapper.get('.scene-decor.left').classes()).toEqual(expect.arrayContaining(['enter-slide', 'exit-fade']))

    await wrapper.get('button.close').trigger('click')
    expect(scene().classes()).toContain('decor-out') // going as the cover closes, and rewinding
    expect(left.props('playing')).toBe(false)
    vi.advanceTimersByTime(2600)
    await nextTick()
    expect(scene().classes()).toContain('decor-ready') // under the cover: set back to come in again
  })

  it("plays the intro's version nearest the invitation's shape", async () => {
    const c = config()
    c.animation.intro = 7
    const desktop = {
      frame_count: 3, width: 1920, height: 1080, frames_url: '/media/openings/x/desktop/f-ab12cd34-{n}.webp', background: '/media/d-bg.webp',
      left: null, right: null, idle: null, idle_frames: null, background_frames: null, left_frames: null, right_frames: null,
    }
    const opening = {
      id: 7, name: 'Curtain', playback: 'scroll' as const, fps: 30, scroll_screens: 3, frame_count: 2, width: 720, height: 1560,
      frames_url: '/media/openings/x/f{n}.webp', background: '/media/bg.webp', left: null, right: null, screens: { desktop },
    }
    const size = (width: number, height: number) => Object.assign(window, { innerWidth: width, innerHeight: height })
    const shown = (wrapper: ReturnType<typeof mount>) => wrapper.getComponent({ name: 'InviteSequence' }).props('opening').frames_url
    try {
      size(1440, 900)
      const wide = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening } } })
      expect(shown(wide)).toBe(desktop.frames_url)
      expect(wide.get('.scene-front img.scene-bg').attributes('src')).toBe('/media/d-bg.webp')
      expect(wide.findAll('img.scene-bg').map((i) => i.attributes('src'))).toContain('/media/openings/x/desktop/f-ab12cd34-2.webp') // its last frame behind
      wide.unmount()
      size(390, 844)
      const tall = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening } } })
      expect(shown(tall)).toBe(opening.frames_url)
      tall.unmount()
    } finally {
      size(1024, 768)
    }
  })

  it('stretches the end scene to the screen when its animation says so, else fills and crops as before', () => {
    const c = config()
    c.animation.intro = 7
    const opening = (fit?: 'cover' | 'stretch') => ({
      id: 7, name: 'Curtain', playback: 'scroll' as const, fps: 30, scroll_screens: 3, frame_count: 2, width: 720, height: 1560,
      frames_url: '/media/openings/x/f{n}.webp', background: '/media/bg.webp', left: null, right: null, ...(fit ? { fit } : {}),
    })
    const root = (fit?: 'cover' | 'stretch') => mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening(fit) } } })
    expect(root('stretch').classes()).toContain('fit-stretch')
    expect(root('cover').classes()).not.toContain('fit-stretch')
    expect(root().classes()).not.toContain('fit-stretch') // (an older copy, without it)
  })

  it("draws the intro's overlay in front of the words, or behind them when its screen's version says so", () => {
    const c = config()
    c.animation.intro = 7
    const desktop = {
      frame_count: 3, width: 1920, height: 1080, frames_url: '/media/openings/x/desktop/f-ab12cd34-{n}.webp', background: '/media/d-bg.webp',
      background_front: true, left: null, right: null, idle: null, idle_frames: null, background_frames: null, left_frames: null, right_frames: null,
    }
    const opening = {
      id: 7, name: 'Curtain', playback: 'scroll' as const, fps: 30, scroll_screens: 3, frame_count: 2, width: 720, height: 1560,
      frames_url: '/media/openings/x/f{n}.webp', background: '/media/bg.webp', background_front: false, left: '/media/l.webp', right: null,
      screens: { desktop },
    }
    const size = (width: number, height: number) => Object.assign(window, { innerWidth: width, innerHeight: height })
    try {
      size(390, 844)
      const phone = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening } } })
      // Behind the words: over the last frame, in the scene under the invitation; the decoration stays in front.
      expect(phone.findAll('.scene:not(.scene-front) img.scene-bg').map((i) => i.attributes('src'))).toEqual(['/media/openings/x/f1.webp', '/media/bg.webp'])
      expect(phone.find('.scene-front img.scene-bg').exists()).toBe(false)
      expect(phone.find('.scene-front img.scene-decor.left').exists()).toBe(true)
      phone.unmount()
      size(1440, 900)
      const wide = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: opening } } })
      expect(wide.get('.scene-front img.scene-bg').attributes('src')).toBe('/media/d-bg.webp') // the laptop's own: in front
      wide.unmount()
      // Older data without the setting: in front, as before.
      size(390, 844)
      const older = mount(InvitationView, { props: { config: c, images: {}, event, openings: { 7: { ...opening, background_front: undefined } } } })
      expect(older.get('.scene-front img.scene-bg').attributes('src')).toBe('/media/bg.webp')
      older.unmount()
    } finally {
      size(1024, 768)
    }
  })

  describe('with the cover first, then the intro', () => {
    const opening = (playback: 'autoplay' | 'scroll') => ({
      7: {
        id: 7, name: 'Curtain', playback, fps: 30, scroll_screens: 3, frame_count: 2, width: 9, height: 16,
        frames_url: '/media/openings/x/f{n}.webp', background: null, left: null, right: null,
      },
    })
    const coverFirst = (blend = false) => {
      const c = config()
      c.animation.intro = 7
      c.animation.cover_first = true
      c.animation.cover_blend = blend
      return c
    }
    const shown = (el: { element: Element }) => (el.element as HTMLElement).style.display !== 'none'
    type View = { phase: string }

    it('starts on the cover, opens onto the intro, then the intro opens the invitation', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(), images: {}, event, openings: opening('autoplay') } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      const sequence = () => wrapper.get('.sequence')
      expect(vm.phase).toBe('cover')
      expect(shown(wrapper.get('.cover'))).toBe(true)
      expect(shown(sequence())).toBe(true) // the intro under it, on its first frame (it comes after)
      expect(wrapper.get('.invitation').classes()).toContain('cover-first')

      await wrapper.get('.cover').trigger('click')
      expect(vm.phase).toBe('opening')
      expect(shown(sequence())).toBe(true) // under the cover as it opens
      expect(wrapper.get('.stage').classes()).toContain('hidden') // not the invitation yet
      vi.advanceTimersByTime(2600)
      await nextTick()
      expect(vm.phase).toBe('intro')
      expect(shown(wrapper.get('.cover'))).toBe(false)

      const intro = wrapper.getComponent({ name: 'InviteSequence' })
      intro.vm.$emit('open')
      intro.vm.$emit('fading')
      await nextTick()
      expect(wrapper.get('.stage').classes()).not.toContain('hidden') // the frames dissolve into the invitation
      intro.vm.$emit('done')
      await nextTick()
      expect(vm.phase).toBe('open')
      expect(shown(wrapper.get('.cover'))).toBe(false)
      expect(wrapper.emitted('opened')).toHaveLength(1)
    })

    it('closes back to the start: the intro plays back, then the cover closes over it', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(), images: {}, event, openings: opening('autoplay'), startOpen: true } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      await wrapper.get('button.close').trigger('click')
      expect(vm.phase).toBe('intro-back')
      wrapper.getComponent({ name: 'InviteSequence' }).vm.$emit('closed')
      await nextTick()
      expect(vm.phase).toBe('closing')
      expect(wrapper.get('.cover').classes()).toContain('closing')
      expect(wrapper.get('.stage').classes()).not.toContain('leaving') // over the intro, not the invitation
      vi.advanceTimersByTime(2600)
      await nextTick()
      expect(vm.phase).toBe('cover')
    })

    it('goes back from the top of the invitation into the intro, not to the cover', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(), images: {}, event, openings: opening('autoplay'), startOpen: true } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      wrapper.get('.invitation').element.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
      await nextTick()
      expect(vm.phase).toBe('intro-back')
      wrapper.getComponent({ name: 'InviteSequence' }).vm.$emit('closed')
      await nextTick()
      expect(vm.phase).toBe('intro') // and stays in it
    })

    it('with style "None", brings its words back on the first frame once the intro has played back', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(true), images: {}, event, openings: opening('autoplay'), startOpen: true } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      wrapper.get('.invitation').element.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
      await nextTick()
      expect(vm.phase).toBe('intro-back')
      wrapper.getComponent({ name: 'InviteSequence' }).vm.$emit('closed') // on its first frame
      await nextTick()
      expect(vm.phase).toBe('closing')
      expect(wrapper.get('.cover').classes()).toContain('closing') // the words fading in
      vi.advanceTimersByTime(750)
      await nextTick()
      expect(vm.phase).toBe('cover')
    })

    it('goes back to the cover with a scroll up at the very start of the intro, not one that only brought it there', async () => {
      for (const playback of ['scroll', 'autoplay'] as const) {
        const wrapper = mount(InvitationView, { props: { config: coverFirst(), images: {}, event, openings: opening(playback) } })
        await flushPromises()
        const vm = wrapper.vm as unknown as View
        await wrapper.get('.cover').trigger('click')
        vi.advanceTimersByTime(2600) // the cover open, the intro in front
        await nextTick()
        expect(vm.phase).toBe('intro')
        const wheel = (deltaY: number) => wrapper.get('.sequence').element.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }))
        wheel(-120) // still settling: the scroll that may have opened it
        await nextTick()
        expect(vm.phase).toBe('intro')
        vi.advanceTimersByTime(1100)
        vi.setSystemTime(Date.now() + 1000) // a fresh turn of the wheel
        wheel(-120)
        await nextTick()
        expect(vm.phase, playback).toBe('closing')
        vi.advanceTimersByTime(2600)
        await nextTick()
        expect(vm.phase, playback).toBe('cover')
        wrapper.unmount()
      }
    })

    it('with style "None", puts the words on the intro, fades them out, then a tap plays it', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(true), images: {}, event, openings: opening('autoplay') } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      expect(wrapper.get('.cover').classes()).toEqual(expect.arrayContaining(['blend', 'style-fade']))
      expect(shown(wrapper.get('.sequence'))).toBe(true) // its frame under the words
      await wrapper.get('.cover').trigger('click')
      expect(vm.phase).toBe('opening') // the words fading, the intro not begun
      expect(wrapper.get('.cover').classes()).toContain('opening')
      vi.advanceTimersByTime(750)
      await nextTick()
      expect(vm.phase).toBe('intro-out') // gone: it plays
      expect(shown(wrapper.get('.cover'))).toBe(false)
    })

    it('with style "None" and a scroll intro, a scroll fades the words out as it plays the frames, and they fade in again at its first frame', async () => {
      const scrollBy = vi.fn()
      Object.defineProperty(HTMLElement.prototype, 'scrollBy', { value: scrollBy, configurable: true, writable: true })
      try {
        const wrapper = mount(InvitationView, { props: { config: coverFirst(true), images: {}, event, openings: opening('scroll') } })
        await flushPromises()
        const vm = wrapper.vm as unknown as View
        wrapper.get('.cover').element.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))
        await nextTick()
        expect(vm.phase).toBe('intro')
        expect(wrapper.get('.cover').classes()).toContain('opening') // the words fading over the frames
        expect(scrollBy).toHaveBeenCalledWith({ top: 120 }) // which follow the scroll at once
        vi.advanceTimersByTime(1100)
        await nextTick()
        expect(shown(wrapper.get('.cover'))).toBe(false)
        // Scrolled back to its first frame: the words fade in again by themselves.
        wrapper.getComponent({ name: 'InviteSequence' }).vm.$emit('start')
        await nextTick()
        expect(vm.phase).toBe('closing')
        expect(wrapper.get('.cover').classes()).toContain('closing')
        vi.advanceTimersByTime(750)
        await nextTick()
        expect(vm.phase).toBe('cover')
      } finally {
        delete (HTMLElement.prototype as { scrollBy?: unknown }).scrollBy
      }
    })

    it('with style "None" and a scroll intro, a slow swipe up on the words adds up and starts the intro', async () => {
      const scrollBy = vi.fn()
      Object.defineProperty(HTMLElement.prototype, 'scrollBy', { value: scrollBy, configurable: true, writable: true })
      try {
        const wrapper = mount(InvitationView, { props: { config: coverFirst(true), images: {}, event, openings: opening('scroll') } })
        await flushPromises()
        const vm = wrapper.vm as unknown as View
        const touch = (type: string, y: number) => {
          const e = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientY: y }] })
          wrapper.get('.cover').element.dispatchEvent(e)
        }
        touch('touchstart', 400)
        for (let y = 398; y >= 390; y -= 2) touch('touchmove', y) // 2px at a time
        await nextTick()
        expect(vm.phase).toBe('intro') // the words fading, the intro begun
        expect(wrapper.get('.cover').classes()).toContain('opening')
      } finally {
        delete (HTMLElement.prototype as { scrollBy?: unknown }).scrollBy
      }
    })

    it('has a cover of another style wait for a scroll begun at the first frame', async () => {
      const wrapper = mount(InvitationView, { props: { config: coverFirst(), images: {}, event, openings: opening('scroll') } })
      await flushPromises()
      const vm = wrapper.vm as unknown as View
      await wrapper.get('.cover').trigger('click')
      vi.advanceTimersByTime(2600)
      await nextTick()
      wrapper.getComponent({ name: 'InviteSequence' }).vm.$emit('start')
      await nextTick()
      expect(vm.phase).toBe('intro') // (it closes over the frames: only on a fresh scroll up)
    })

    it('plays as before without an intro, or with the order not swapped', async () => {
      const noIntro = config()
      noIntro.animation.cover_first = true
      noIntro.animation.cover_blend = true
      const alone = mount(InvitationView, { props: { config: noIntro, images: {}, event } })
      expect((alone.vm as unknown as View).phase).toBe('cover')
      expect(alone.get('.cover').classes()).not.toContain('blend') // nothing to blend into
      expect(alone.get('.invitation').classes()).not.toContain('cover-first')
      const usual = config()
      usual.animation.intro = 7
      const wrapper = mount(InvitationView, { props: { config: usual, images: {}, event, openings: opening('autoplay') } })
      expect((wrapper.vm as unknown as View).phase).toBe('intro')
      wrapper.get('.sequence').element.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
      await nextTick()
      expect((wrapper.vm as unknown as View).phase).toBe('intro') // nothing before it
    })
  })

  it('has no close button when the opening is turned off', () => {
    const c = config()
    c.animation.enabled = false
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, event } })
    expect(wrapper.find('button.close').exists()).toBe(false)
  })

  it('can replay the opening (the editor preview starts open)', async () => {
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, event, startOpen: true } })
    expect(wrapper.get<HTMLElement>('.cover').element.style.display).toBe('none') // hidden once open, not removed (onWheel)
    ;(wrapper.vm as unknown as { replay: () => void }).replay()
    await nextTick()
    expect(wrapper.get<HTMLElement>('.cover').element.style.display).toBe('')
  })

  it('shows uploaded photos and the gallery', async () => {
    const c = config()
    c.content.hero_photo = 1
    c.content.gallery = [1, 2]
    c.animation.enabled = false
    const images = { '1': 'http://x/1.jpg', '2': 'http://x/2.jpg' }
    const wrapper = mount(InvitationView, { props: { config: c, images, event } })
    expect(wrapper.get('.hero img').attributes('src')).toBe('http://x/1.jpg')
    expect(wrapper.findAll('.thumb img').map((i) => i.attributes('src'))).toEqual(['http://x/1.jpg', 'http://x/2.jpg'])
  })
})

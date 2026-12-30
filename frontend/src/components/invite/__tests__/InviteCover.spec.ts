import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import InviteCover from '@/components/invite/InviteCover.vue'
import { contrastOn, defaultConfig } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

function cover(animation: Partial<ReturnType<typeof defaultConfig>['animation']> = {}) {
  const config = defaultConfig()
  config.animation = { ...config.animation, style: 'envelope', ...animation }
  return mount(InviteCover, {
    props: { config, names: { partner1: 'Sokha', partner2: 'Dara' }, images: {}, labels: inviteLabels('en', 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' },
  })
}

describe('InviteCover', () => {
  it("shows the organizer's description in the language shown, where and as wide as set; none, nothing", () => {
    const config = defaultConfig()
    config.animation = { ...config.animation, cover_desc_at_en: 20, cover_desc_width_en: 50, cover_desc_px_en: 18 }
    const shown = (cover_description?: string) =>
      mount(InviteCover, {
        props: {
          config, names: { partner1: 'Sokha', partner2: 'Dara', language: 'en' as const, cover_description }, images: {},
          labels: inviteLabels('en', 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' as const,
        },
      })
    expect(shown().find('.description').exists()).toBe(false) // the cover as before
    expect(shown('').find('.description').exists()).toBe(false)
    const wrapper = shown('<p class="al-left"><b>Join <span style="--fs:24">us</span></b></p><hr><img src=x onerror="alert(1)"><script>alert(2)</script>')
    const description = wrapper.get('.description')
    expect(description.element.innerHTML).toBe('<p class="al-left"><b>Join <span style="--fs:24">us</span></b></p><hr>')
    expect(description.find('img').exists()).toBe(false) // cleaned again before it is drawn
    expect(description.find('script').exists()).toBe(false)
    const style = wrapper.get('.cover').attributes('style')
    expect(style).toContain('--desc-at: 20')
    expect(style).toContain('--desc-width: 50')
    expect(style).toContain('--desc-px: 18')
    expect(description.attributes('style') ?? '').not.toContain('--desc-line') // the usual line height

    // Its own line height and the invitation's text font.
    config.animation = { ...config.animation, cover_desc_line_en: 200, cover_desc_font_en: 'invitation' }
    const own = shown('<p>Join us</p>').get('.description').attributes('style')
    expect(own).toContain('--desc-line: 2')
    expect(own).toContain('font-family:')
  })

  it("takes its own text and accent colours, else cream or dark to suit it and Appearance's accent", () => {
    const config = defaultConfig()
    const style = () =>
      mount(InviteCover, {
        props: { config, names: { partner1: 'Sokha', partner2: 'Dara' }, images: {}, labels: inviteLabels('en', 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' as const },
      }).get('.cover').attributes('style')
    config.design = { ...config.design, accent: '#c9a24a' }
    config.animation = { ...config.animation, cover_color: '#6e1423' }
    expect(style()).toContain(`--ink: ${contrastOn('#6e1423')}`)
    expect(style()).toContain('--gold: #c9a24a')
    config.animation = { ...config.animation, cover_text_color: '#123456', cover_accent: '#1f6f5c' }
    expect(style()).toContain('--ink: #123456')
    expect(style()).toContain('--gold: #1f6f5c')
  })

  it("sizes the guest's name in the language shown", () => {
    const config = defaultConfig()
    config.animation = { ...config.animation, cover_guest: true, cover_guest_name_size_km: 150, cover_guest_name_size_en: 60 }
    const scale = (language: 'km' | 'en') =>
      mount(InviteCover, {
        props: {
          config, names: { partner1: 'Sokha', partner2: 'Dara', language }, guestName: { km: 'Vanna', en: 'Vanna' }, images: {},
          labels: inviteLabels(language, 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' as const,
        },
      }).get('.guest').attributes('style')
    expect(scale('km')).toContain('--guest-scale: 1.5')
    expect(scale('en')).toContain('--guest-scale: 0.6')
  })

  it('with style "None", has no cover of its own and comes and goes as the fade does; else as before', () => {
    const blended = (style: 'envelope' | 'gatefold') =>
      mount(InviteCover, {
        props: {
          config: { ...defaultConfig(), animation: { ...defaultConfig().animation, style, cover_image: 3 } },
          names: { partner1: 'Sokha', partner2: 'Dara' }, images: { 3: '/media/cover.jpg' }, labels: inviteLabels('en', 'classic'),
          namesFont: 'serif', fontsReady: true, mode: 'idle', blend: true,
        },
      })
    for (const style of ['envelope', 'gatefold'] as const) {
      const wrapper = blended(style)
      expect(wrapper.get('.cover').classes()).toEqual(expect.arrayContaining(['blend', 'style-fade']))
      expect(wrapper.find('.flap').exists()).toBe(false)
      expect(wrapper.find('.seal-layer').exists()).toBe(false)
      expect(wrapper.find('.cover-image').exists()).toBe(false) // it would hide the frame
    }
    // Without it, the style's own cover (an envelope: its flap), as before.
    const usual = cover()
    expect(usual.get('.cover').classes()).toContain('style-envelope')
    expect(usual.get('.cover').classes()).not.toContain('blend')
    expect(usual.find('.flap').exists()).toBe(true)
  })

  it('has its border and ornaments unless the organizer turns them off', () => {
    expect(cover().find('.frame').exists()).toBe(true)
    expect(cover({ cover_border: false }).find('.frame').exists()).toBe(false)
  })

  it('moves each of its lines up or down as set, all in place by default', () => {
    const style = (wrapper: ReturnType<typeof cover>) => (wrapper.get('.cover').element as HTMLElement).style
    expect(style(cover()).getPropertyValue('--title-y')).toBe('0')
    const vars = ['--title-y', '--names-y', '--guest-y', '--hint-y']
    // Shown in Khmer: its own places, not English's.
    const moved = style(cover({ cover_title_y_km: -10, cover_names_y_km: 5, cover_guest_y_km: 20, cover_hint_y_km: -30, cover_title_y_en: 40 }))
    expect(vars.map((v) => moved.getPropertyValue(v))).toEqual(['-10', '5', '20', '-30'])
    const english = style(cover({ cover_title_y_en: 40, cover_names_y_en: -5 }))
    expect(vars.map((v) => english.getPropertyValue(v))).toEqual(['0', '0', '0', '0'])
  })

  it("writes its heading in the invitation's font when set to, else as before", () => {
    const heading = (font: 'default' | 'invitation') => {
      const config = defaultConfig() // shown in Khmer
      config.design.cover_title_follow_km = font === 'invitation'
      const wrapper = mount(InviteCover, {
        props: { config, names: { partner1: 'Sokha', partner2: 'Dara' }, images: {}, labels: inviteLabels('km', 'classic'), namesFont: "'Moul', serif", fontsReady: true, mode: 'idle' },
      })
      return wrapper.findAll('.eyebrow').map((e) => [(e.element as HTMLElement).style.fontFamily.replace(/"/g, "'"), e.classes('own-font')])
    }
    expect(new Set(heading('invitation').map(String))).toEqual(new Set(["'Moul', serif,true"])) // as written, not spaced capitals
    expect(new Set(heading('default').map(String))).toEqual(new Set([',false']))
  })
})

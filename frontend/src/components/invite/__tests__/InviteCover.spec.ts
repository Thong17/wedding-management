import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import InviteCover from '@/components/invite/InviteCover.vue'
import { defaultConfig } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

function cover(animation: Partial<ReturnType<typeof defaultConfig>['animation']> = {}) {
  const config = defaultConfig()
  config.animation = { ...config.animation, style: 'envelope', ...animation }
  return mount(InviteCover, {
    props: { config, names: { partner1: 'Sokha', partner2: 'Dara' }, images: {}, labels: inviteLabels('en', 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' },
  })
}

describe('InviteCover', () => {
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

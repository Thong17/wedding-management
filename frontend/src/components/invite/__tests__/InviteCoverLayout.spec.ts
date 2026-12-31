import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteCover from '@/components/invite/InviteCover.vue'
import { defaultConfig, type PreviewDevice } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

const LABELS = { title: 'Heading', emblem: 'Emblem', names: 'Names', guest: 'Guest', desc: 'Description', hint: 'Tap to open', reset: 'Reset' }

function cover(config = defaultConfig(), screen?: PreviewDevice, edit = false) {
  return mount(InviteCover, {
    attachTo: document.body,
    props: {
      config, names: { partner1: 'Sokha', partner2: 'Dara', language: 'en' as const }, images: {}, labels: inviteLabels('en', 'classic'),
      namesFont: 'serif', fontsReady: true, mode: 'idle' as const, screen, edit: edit ? { labels: LABELS } : null,
    },
  })
}
const vars = (wrapper: ReturnType<typeof cover>, ...names: string[]) => names.map((n) => (wrapper.get('.cover').element as HTMLElement).style.getPropertyValue(n))
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('InviteCover laid out per screen', () => {
  it("draws today's layout without one of its own, on any screen", () => {
    const config = defaultConfig()
    Object.assign(config.animation, { cover_names_y_en: 4, cover_desc_at_en: 30, cover_guest_name_size_en: 120 })
    for (const screen of [undefined, 'phone', 'desktop'] as const) {
      expect(vars(cover(config, screen), '--names-y', '--desc-at', '--desc-width', '--desc-px', '--seal-y', '--seal-scale', '--hint-scale')).toEqual(['4', '30', '80', '15', '0', '1', '1'])
    }
  })

  it("takes a screen's own layout on that screen only", () => {
    const config = defaultConfig()
    config.animation.cover_screens = { desktop: { en: { names: { y: 12, size: 140 }, emblem: { y: -5, size: 150 }, desc: { width: 45 } } } }
    expect(vars(cover(config, 'desktop'), '--names-y', '--cover-names-scale', '--seal-y', '--seal-scale', '--desc-width')).toEqual(['12', '1.4', '-5', '1.5', '45'])
    expect(vars(cover(config, 'phone'), '--names-y', '--cover-names-scale', '--seal-y', '--seal-scale', '--desc-width')).toEqual(['0', '1', '0', '1', '80'])
  })

  it('has no boxes on the guest page', async () => {
    const wrapper = cover(defaultConfig(), 'phone')
    await settle()
    expect(wrapper.find('.edit-layer').exists()).toBe(false)
    wrapper.unmount()
  })

  describe('in the designer (edit)', () => {
    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number)
      vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
      // jsdom lays nothing out: every item 100 × 40 at (50, 100), the cover 400 × 500.
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return (this.classList.contains('cover') ? new DOMRect(0, 0, 400, 500) : new DOMRect(50, 100, 100, 40)) as DOMRect
      })
      vi.spyOn(document, 'createRange').mockImplementation(() => ({ selectNodeContents: () => undefined, getBoundingClientRect: () => new DOMRect(50, 100, 100, 40) }) as unknown as Range)
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('cover') ? 400 : 100
      })
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })
    const press = (el: Element, type: string, x: number, y: number) => el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))

    it('selects a box on a click without opening the cover; a click beside it lets go, then opens', async () => {
      const wrapper = cover(defaultConfig(), 'desktop', true)
      await settle()
      expect(wrapper.findAll('.edit-box').map((b) => b.attributes('data-box'))).toEqual(['title', 'emblem', 'names', 'guest', 'hint'])
      await wrapper.get('[data-box="names"]').trigger('click')
      expect(wrapper.get('[data-box="names"]').classes()).toContain('selected')
      expect(wrapper.get('.edit-chip').text()).toContain('Names · 100%')
      expect(wrapper.emitted('open')).toBeUndefined()
      await wrapper.get('.edit-layer').trigger('click')
      expect(wrapper.find('.edit-box.selected').exists()).toBe(false)
      expect(wrapper.emitted('open')).toBeUndefined()
      await wrapper.get('.edit-layer').trigger('click')
      expect(wrapper.emitted('open')).toHaveLength(1)
      wrapper.unmount()
    })

    it("moves a box up or down and scales it by dragging, for the screen and language shown", async () => {
      const wrapper = cover(defaultConfig(), 'desktop', true)
      await settle()
      press(wrapper.get('[data-box="names"]').element, 'pointerdown', 100, 100)
      press(window as unknown as Element, 'pointermove', 130, 150) // 50 px down a cover 500 high: 10 %
      press(window as unknown as Element, 'pointerup', 130, 150)
      expect(wrapper.emitted('layout')?.at(-1)).toEqual([{ screen: 'desktop', lang: 'en', box: 'names', field: 'y', value: 10 }])
      await wrapper.vm.$nextTick()
      // The corner: twice as far from the box's middle (100, 120), twice the size (kept to its range).
      press(wrapper.get('[data-handle="scale"]').element, 'pointerdown', 120, 120)
      press(window as unknown as Element, 'pointermove', 130, 120)
      expect(wrapper.emitted('layout')?.at(-1)).toEqual([{ screen: 'desktop', lang: 'en', box: 'names', field: 'size', value: 150 }])
      press(window as unknown as Element, 'pointermove', 200, 120)
      expect(wrapper.emitted('layout')?.at(-1)).toEqual([{ screen: 'desktop', lang: 'en', box: 'names', field: 'size', value: 160 }])
      press(window as unknown as Element, 'pointerup', 200, 120)
      press(window as unknown as Element, 'pointermove', 400, 400) // let go: nothing more
      expect(wrapper.emitted('layout')).toHaveLength(3)
      await wrapper.get('.edit-chip button').trigger('click')
      expect(wrapper.emitted('reset')).toEqual([[{ screen: 'desktop', lang: 'en', box: 'names' }]])
      wrapper.unmount()
    })

    it("keeps its touches from the invitation's swipes, and lets go of a box at a press outside the cover", async () => {
      const outside = document.createElement('button')
      document.body.append(outside)
      const parent = document.createElement('div')
      document.body.append(parent)
      const touches = vi.fn()
      parent.addEventListener('touchstart', touches)
      parent.addEventListener('touchmove', touches)
      const wrapper = mount(InviteCover, {
        attachTo: parent,
        props: {
          config: defaultConfig(), names: { partner1: 'Sokha', partner2: 'Dara', language: 'en' as const }, images: {}, labels: inviteLabels('en', 'classic'),
          namesFont: 'serif', fontsReady: true, mode: 'idle' as const, screen: 'phone' as const, edit: { labels: LABELS },
        },
      })
      await settle()
      const names = wrapper.get('[data-box="names"]')
      names.element.dispatchEvent(new Event('touchstart', { bubbles: true }))
      names.element.dispatchEvent(new Event('touchmove', { bubbles: true }))
      expect(touches).not.toHaveBeenCalled()
      await names.trigger('click')
      expect(names.classes()).toContain('selected')
      names.element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })) // on the cover: kept
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.edit-box.selected').exists()).toBe(true)
      outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      await wrapper.vm.$nextTick()
      expect(wrapper.find('.edit-box.selected').exists()).toBe(false)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })) // the keys are the page's again
      expect(wrapper.emitted('layout')).toBeUndefined()
      wrapper.unmount()
      outside.remove()
      parent.remove()
    })

    it("widens the description from its side", async () => {
      const wrapper = mount(InviteCover, {
        attachTo: document.body,
        props: {
          config: defaultConfig(), names: { partner1: 'Sokha', partner2: 'Dara', language: 'en' as const, cover_description: '<p>Join us</p>' }, images: {},
          labels: inviteLabels('en', 'classic'), namesFont: 'serif', fontsReady: true, mode: 'idle' as const, screen: 'tablet' as const, edit: { labels: LABELS },
        },
      })
      await settle()
      await wrapper.get('[data-box="desc"]').trigger('click')
      press(wrapper.get('[data-handle="right"]').element, 'pointerdown', 150, 120)
      press(window as unknown as Element, 'pointermove', 170, 120) // 20 px each side of a cover 400 wide: 10 %
      expect(wrapper.emitted('layout')?.at(-1)).toEqual([{ screen: 'tablet', lang: 'en', box: 'desc', field: 'width', value: 90 }])
      press(window as unknown as Element, 'pointerup', 170, 120)
      wrapper.unmount()
    })
  })
})

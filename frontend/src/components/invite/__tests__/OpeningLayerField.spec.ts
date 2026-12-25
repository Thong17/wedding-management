import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import type { ApiOpening } from '@/api/types'
import OpeningLayerField from '@/components/invite/OpeningLayerField.vue'

const style = (extra: Partial<ApiOpening> = {}) =>
  ({
    id: 7, name: 'Curtain', playback: 'scroll', fps: 30, scroll_screens: 3, frame_count: 2, width: 720, height: 1280,
    frames_url: '/media/openings/x/f{n}.webp', background: '/media/bg.webp', left: null, right: null,
    status: 'ready', active: true, in_use: 0, ...extra,
  }) as ApiOpening
const field = (layer: 'background' | 'left', extra: Partial<ApiOpening> = {}) =>
  mount(OpeningLayerField, { props: { style: style(extra), layer, label: 'Overlay', busy: false, progress: null } })

describe('OpeningLayerField', () => {
  it("offers the overlay's in-front box, ticked unless the version puts it behind the words", async () => {
    const front = field('background')
    const box = () => front.get<HTMLInputElement>('input[type="checkbox"]')
    expect(box().element.checked).toBe(true) // older data without the setting: in front, as before
    await box().setValue(false)
    expect(front.emitted('set')).toEqual([[{ front: false }]])
    expect(box().element.checked).toBe(true) // shows what is saved until the editor saves the change

    const behind = field('background', { background_front: false })
    expect(behind.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(false)
    expect(behind.text()).toContain('any picture will do')
  })

  it('is only on the overlay, not the decorations', () => {
    expect(field('left', { left: '/media/l.webp' }).find('input[type="checkbox"]').exists()).toBe(false)
  })
})

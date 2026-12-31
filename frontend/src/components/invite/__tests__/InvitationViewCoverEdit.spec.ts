import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import InvitationView from '@/components/invite/InvitationView.vue'
import InviteCover from '@/components/invite/InviteCover.vue'
import { defaultConfig } from '@/invite/config'

vi.mock('@/invite/fonts', async (original) => ({
  ...(await original<typeof import('@/invite/fonts')>()),
  loadFonts: () => Promise.resolve(),
}))

const LABELS = { title: 'Heading', emblem: 'Emblem', names: 'Names', guest: 'Guest', desc: 'Description', hint: 'Tap to open', reset: 'Reset' }

describe("InvitationView: the designer's cover boxes", () => {
  it('offers them only while the cover is on screen, and never without the designer', async () => {
    const shown = async (props: Record<string, unknown>) => {
      const wrapper = mount(InvitationView, { props: { config: defaultConfig(), images: {}, ...props } })
      await flushPromises()
      const edit = wrapper.findComponent(InviteCover).props('edit')
      wrapper.unmount()
      return edit
    }
    expect(await shown({ editCover: { labels: LABELS } })).toEqual({ labels: LABELS }) // the closed cover
    expect(await shown({ editCover: { labels: LABELS }, startOpen: true })).toBeNull() // open: the cover only hidden
    expect(await shown({})).toBeNull() // the guest's page
  })
})

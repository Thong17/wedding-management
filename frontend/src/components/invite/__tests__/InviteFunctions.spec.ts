import { flushPromises, mount } from '@vue/test-utils'
import { http as mswHttp, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { API_URL } from '@/api/http'
import InvitationView from '@/components/invite/InvitationView.vue'
import InvitePhotos from '@/components/invite/InvitePhotos.vue'
import InvitePhotoWall from '@/components/invite/InvitePhotoWall.vue'
import InviteRsvp from '@/components/invite/InviteRsvp.vue'
import InviteWishes from '@/components/invite/InviteWishes.vue'
import { resetGuestName } from '@/invite/guestName'
import { resetGuestPhotos } from '@/invite/guestPhotos'
import { resetGuestWishes } from '@/invite/guestWishes'
import { defaultConfig } from '@/invite/config'
import { inviteLabels } from '@/invite/labels'

vi.mock('@/invite/fonts', async (original) => ({
  ...(await original<typeof import('@/invite/fonts')>()),
  loadFonts: () => Promise.resolve(),
}))

const server = setupServer(
  mswHttp.get(`${API_URL}/public/invites/:slug/wishes/`, () => HttpResponse.json({ results: [{ id: 1, name: 'Dara', body: '<b>Congratulations</b><img src=x onerror=alert(1)>', created_at: '2026-12-22T09:00:00Z' }], more: false })),
  mswHttp.get(`${API_URL}/public/invites/:slug/photos/`, () => HttpResponse.json({ results: [], more: false })),
)
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
afterEach(() => {
  server.resetHandlers()
  localStorage.clear()
  resetGuestName()
  resetGuestPhotos()
  resetGuestWishes()
})
beforeEach(() => {
  Element.prototype.scrollIntoView ??= () => {}
})

function config() {
  const c = defaultConfig()
  c.content.language = 'en'
  c.animation.enabled = false // no cover: straight to the invitation
  c.features.order = ['photos', 'rsvp', 'outfit', 'wishes']
  c.features.rsvp.enabled = true
  c.features.wishes.enabled = true
  c.features.photos.enabled = true
  c.features.outfit.enabled = true
  c.features.outfit.items = [{ color: '#c9a14a', image: 3, title_km: 'មាស', title_en: 'Gold' }]
  return c
}
const labels = inviteLabels('en')

describe('the invitation functions', () => {
  it('shows the ones switched on in the order chosen, with an anchor each', async () => {
    const c = config()
    c.features.photos.enabled = false
    const wrapper = mount(InvitationView, { props: { config: c, images: { 3: '/gold.webp' }, slug: 'sokha-dara' } })
    await flushPromises()
    expect(wrapper.findAll('section.feature').map((s) => s.attributes('id'))).toEqual(['invite-rsvp', 'invite-outfit', 'invite-wishes', 'invite-wish-wall'])
    expect(wrapper.get('#invite-outfit').text()).toContain('Gold')
    expect(wrapper.get('#invite-outfit img').attributes('src')).toBe('/gold.webp')
    // An approved wish, its markup kept to the allowed tags.
    // Approved wishes: at the very bottom, after the thank-you notes (and gift QR codes), as cards with the name.
    const ids = wrapper.findAll('.invite-card > section').map((s) => s.attributes('id') ?? s.classes()[0])
    expect(ids.indexOf('invite-wish-wall')).toBeGreaterThan(ids.indexOf('closing'))
    expect(wrapper.find('#invite-wishes .wish-card').exists()).toBe(false)
    expect(wrapper.get('#invite-wish-wall .wish-card .name').text()).toBe('Dara')
    expect(wrapper.get('#invite-wish-wall .wish-card .body').html()).toContain('<b>Congratulations</b>')
    expect(wrapper.get('#invite-wish-wall .wish-card .body').html()).not.toContain('img')
  })

  it('an outfit with no items shows nothing', async () => {
    const c = config()
    c.features.outfit.items = []
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, slug: 'sokha-dara' } })
    await flushPromises()
    expect(wrapper.find('#invite-outfit').exists()).toBe(false)
  })

  it('a link with ?to=photos opens the invitation straight there, past the intro and cover', async () => {
    const c = config()
    c.animation.enabled = true // a cover, skipped
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, slug: 'sokha-dara', jumpTo: 'photos' }, attachTo: document.body })
    await flushPromises()
    await new Promise((r) => setTimeout(r, 300)) // shown, and kept there as the page settles
    expect(wrapper.emitted('opened')).toHaveLength(1)
    expect(wrapper.get<HTMLElement>('.cover').element.style.display).toBe('none')
    expect(scrolled.mock.contexts.some((el) => (el as Element).id === 'invite-photos')).toBe(true)
    wrapper.unmount()
  })

  it('asks the name once, in the first function that sends it; the photos keep their no-name switch', async () => {
    const c = config() // photos first
    const wrapper = mount(InvitationView, { props: { config: c, images: {}, startOpen: true } })
    await flushPromises()
    expect(wrapper.findAll('.feature .field input[autocomplete=name]')).toHaveLength(1)
    expect(wrapper.find('#invite-photos .field').exists()).toBe(true)
    expect(wrapper.find('#invite-photos .anonymous').exists()).toBe(true)
    // Wishes first, then the outfit: the name goes to the wishes; the photos keep only their switch.
    await wrapper.setProps({ config: { ...c, features: { ...c.features, order: ['outfit', 'wishes', 'rsvp', 'photos'] } } })
    expect(wrapper.findAll('.feature .field input[autocomplete=name]')).toHaveLength(1)
    expect(wrapper.find('#invite-wishes .field').exists()).toBe(true)
    expect(wrapper.find('#invite-photos .field').exists()).toBe(false)
    expect(wrapper.find('#invite-photos .anonymous').exists()).toBe(true)
  })

  it('in the preview the forms show but send nothing', async () => {
    const wrapper = mount(InvitationView, { props: { config: config(), images: {}, startOpen: true } })
    await flushPromises()
    expect(wrapper.get('#invite-rsvp .send').attributes('disabled')).toBeDefined()
    expect(wrapper.get('#invite-photos .add').attributes('disabled')).toBeDefined()
    expect(wrapper.get('#invite-rsvp').text()).toContain('Sending works on the published invitation only.')
  })
})

describe('the guest name', () => {
  it('is typed once for every form, and remembered in this browser', async () => {
    server.use(
      mswHttp.get(`${API_URL}/public/invites/s/wishes/`, () => HttpResponse.json({ results: [], more: false })),
      mswHttp.get(`${API_URL}/public/invites/s/photos/`, () => HttpResponse.json({ results: [], more: false })),
    )
    const rsvp = mount(InviteRsvp, { props: { slug: 's', labels, linkName: '' } })
    const wishes = mount(InviteWishes, { props: { slug: 's', labels, linkName: '' } })
    const photos = mount(InvitePhotos, { props: { slug: 's', labels, linkName: '' } })
    await flushPromises()
    await wishes.get('.field input').setValue('Dara')
    expect(wishes.get('.as').text()).toContain('Dara')
    expect(rsvp.get('.as').text()).toContain('Dara')
    expect(localStorage.getItem('wms.guestName')).toBe('Dara')

    // Posting photos without a name: remembered; the name stays for the other forms.
    await photos.get('.anonymous input').setValue(true)
    expect(localStorage.getItem('wms.photoAnonymous')).toBe('1')
    expect(rsvp.get('.as').text()).toContain('Dara')

    // Next time: filled in, ahead of the link's name.
    resetGuestName()
    const later = mount(InviteRsvp, { props: { slug: 's', labels, linkName: 'Sokha' } })
    expect(later.get('.as').text()).toContain('Dara')
    // Change: the box again.
    await later.get('.change').trigger('click')
    expect((later.get('.field input').element as HTMLInputElement).value).toBe('Dara')
  })
})

describe('InvitePhotos: the guest\'s own', () => {
  const photo = (id: number, approved: boolean) => ({ id, name: 'Dara', url: `/p${id}.webp`, thumb: `/p${id}.webp`, blur: '', width: 4, height: 3, created_at: '', approved })
  it('shows them under review where they were added, deletes one after asking; approved, they join the row at the bottom', async () => {
    localStorage.setItem('wms.photos.s', JSON.stringify([{ id: 2, token: 't2' }, { id: 1, token: 't1' }, { id: 9, token: 'gone' }]))
    const asked: unknown[] = []
    const deleted: unknown[] = []
    server.use(
      mswHttp.get(`${API_URL}/public/invites/s/photos/`, () => HttpResponse.json({ results: [{ ...photo(1, true), approved: undefined }, { ...photo(5, true), approved: undefined }], more: false })),
      mswHttp.post(`${API_URL}/public/invites/s/photos/mine/`, async ({ request }) => {
        asked.push(await request.json())
        return HttpResponse.json({ results: [photo(2, false), photo(1, true)] }) // 9: deleted by the hosts
      }),
      mswHttp.delete(`${API_URL}/public/invites/s/photos/2/`, async ({ request }) => {
        deleted.push(await request.json())
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const adding = mount(InvitePhotos, { props: { slug: 's', labels, linkName: '' } })
    const wall = mount(InvitePhotoWall, { props: { slug: 's', labels } })
    await flushPromises()
    expect(asked).toEqual([{ photos: [{ id: 2, token: 't2' }, { id: 1, token: 't1' }, { id: 9, token: 'gone' }] }]) // once, for both
    const srcs = (w: { findAll: typeof wall.findAll }) => w.findAll('.cell, .tile').map((c) => c.get('img').attributes('src'))
    // Where photos are added: the guest's own under review. At the bottom: the approved, newest first.
    expect(srcs(adding)).toEqual(['/p2.webp'])
    expect(adding.get('.cell').text()).toContain('Under review')
    expect(adding.find('.cell .remove').exists()).toBe(true)
    expect(srcs(wall)).toEqual(['/p5.webp', '/p1.webp'])
    expect(wall.findAll('.tile').map((c) => c.find('.remove').exists())).toEqual([false, true]) // only their own
    expect(JSON.parse(localStorage.getItem('wms.photos.s')!)).toEqual([{ id: 2, token: 't2' }, { id: 1, token: 't1' }])

    await adding.get('.cell .remove').trigger('click')
    expect(adding.get('.cell .remove').text()).toBe('Delete?')
    expect(deleted).toEqual([])
    await adding.get('.cell .remove').trigger('click')
    await flushPromises()
    expect(deleted).toEqual([{ token: 't2' }])
    expect(srcs(adding)).toEqual([])
    expect(srcs(wall)).toEqual(['/p5.webp', '/p1.webp'])
    expect(JSON.parse(localStorage.getItem('wms.photos.s')!)).toEqual([{ id: 1, token: 't1' }])
  })
})

describe('InviteRsvp', () => {
  it('shows a little person per head, and none for "can\'t come"', async () => {
    const wrapper = mount(InviteRsvp, { props: { slug: 's', labels, linkName: 'Sokha' } })
    expect(wrapper.findAll('.person:not(.empty)')).toHaveLength(1)
    expect(wrapper.get('.as').text()).toContain('Sokha') // from the link, shown as a line, not a box
    await wrapper.get('input[type=range]').setValue('4')
    expect(wrapper.findAll('.person:not(.empty)')).toHaveLength(4)
    expect(wrapper.get('.count').text()).toBe('4 people')
    await wrapper.get('input[type=range]').setValue('0')
    await nextTick()
    expect(wrapper.find('.person.empty').exists()).toBe(true)
    expect(wrapper.get('.count').text()).toBe("Sorry, I can't make it")
  })

  it('sends the reply, keeps its token, and sends it again to change it', async () => {
    const sent: unknown[] = []
    server.use(
      mswHttp.post(`${API_URL}/public/invites/s/rsvp/`, async ({ request }) => {
        const body = (await request.json()) as { name: string; count: number }
        sent.push(body)
        return HttpResponse.json({ token: 'tok-1', name: body.name, count: body.count })
      }),
    )
    const wrapper = mount(InviteRsvp, { props: { slug: 's', labels, linkName: '' } })
    await wrapper.get('input[type=range]').setValue('3')
    await wrapper.get('.send').trigger('click')
    await flushPromises()
    expect(sent).toEqual([{ name: '', count: 3 }])
    expect(wrapper.text()).toContain('Thank you! We have your reply.')
    expect(wrapper.get('.send').text()).toBe('Change reply')
    expect(wrapper.get('.send').attributes('disabled')).toBeDefined() // nothing changed since

    // Back later, on the same phone: their reply, changed with its token.
    const again = mount(InviteRsvp, { props: { slug: 's', labels, linkName: '' } })
    expect(again.findAll('.person:not(.empty)')).toHaveLength(3)
    await again.get('input[type=range]').setValue('2')
    await again.get('.send').trigger('click')
    await flushPromises()
    expect(sent[1]).toEqual({ name: '', count: 2, token: 'tok-1' })
  })
})

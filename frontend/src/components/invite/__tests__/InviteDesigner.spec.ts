import { flushPromises, mount } from '@vue/test-utils'
import { http as mswHttp, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { TooltipProvider } from 'reka-ui'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { invitesApi } from '@/api/endpoints'
import { API_URL } from '@/api/http'
import type { ApiEvent, ApiInvite } from '@/api/types'
import InviteDesigner from '@/components/invite/InviteDesigner.vue'
import InviteGuestReplies from '@/components/invite/InviteGuestReplies.vue'
import { defaultConfig } from '@/invite/config'
import { crc16 } from '@/offline/inviteQr'

vi.mock('@/invite/fonts', async (original) => ({
  ...(await original<typeof import('@/invite/fonts')>()),
  loadFonts: () => Promise.resolve(),
}))
// Reading a QR code and shrinking a picture need a real browser's image decoding: stood in for here.
const decodeQr = vi.hoisted(() => vi.fn<(file: File) => Promise<string | null>>())
vi.mock('@/utils/decodeQrImage', () => ({ decodeQrImage: decodeQr }))
vi.mock('@/utils/resizeImage', () => ({ resizeImage: async (file: Blob) => new Blob([file], { type: 'image/png' }) }))
const toastSpy = vi.hoisted(() => vi.fn())
vi.mock('@/utils/toast', () => ({ toast: toastSpy }))
// Rendered outside a route here; the leave guard is the router's business.
vi.mock('vue-router', async (original) => ({ ...(await original<typeof import('vue-router')>()), onBeforeRouteLeave: vi.fn() }))

const server = setupServer(mswHttp.all(`${API_URL}/*`, () => HttpResponse.error()))
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
afterEach(() => server.resetHandlers())
beforeEach(() => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})

const event = { id: 7, name: 'Sokha & Dara', date: '2026-12-12', venue: 'Sokha Hotel' } as ApiEvent

/** The designer as the app shows it: inside the tooltip provider App.vue sets up. */
const Designer = defineComponent(() => () => h(TooltipProvider, null, () => h(InviteDesigner, { event })))

function invite(over: Partial<ApiInvite> = {}): ApiInvite {
  const draft = defaultConfig()
  for (const lang of ['km', 'en'] as const) Object.assign(draft.content.text[lang], { partner1: 'Sokha', partner2: 'Dara' })
  return { slug: null, status: 'draft', has_changes: false, published_at: null, revision: 0, draft, images: {}, ornaments: {},
    bank_qr_files: {}, bank_qrs_locked: true, can_manage_bank_qrs: true, ...over }
}

describe('InviteDesigner', () => {
  it('saves the draft, then publishes it and shows the link to share', async () => {
    const saved: unknown[] = []
    const published: unknown[] = []
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite())),
      mswHttp.put(`${API_URL}/events/7/invite/`, async ({ request }) => {
        const body = (await request.json()) as { draft: ApiInvite['draft']; revision: number }
        saved.push(body)
        return HttpResponse.json(invite({ draft: body.draft, revision: 1 }))
      }),
      mswHttp.post(`${API_URL}/events/7/invite/publish/`, async ({ request }) => {
        published.push(await request.json())
        return HttpResponse.json(invite({ status: 'published', slug: 'sokha-dara-ab12', revision: 2, draft: (saved[0] as { draft: ApiInvite['draft'] }).draft }))
      }),
    )
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()

    expect(wrapper.get('.toolbar .badge').text()).toBe('Draft')
    const save = () => wrapper.findAll('.toolbar button').find((b) => b.text().includes('Save draft'))!
    expect(save().attributes('disabled')).toBeDefined() // nothing changed yet

    const title = wrapper.findAll('.panel label').find((l) => l.text().startsWith('Title'))!.get('input')
    await title.setValue('Our Wedding Day')
    expect(wrapper.get('.preview .title').text()).toBe('Our Wedding Day') // live preview, unsaved
    await save().trigger('click')
    await flushPromises()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ revision: 0, draft: { content: { text: { km: { title: 'Our Wedding Day' } } } } })
    expect(save().attributes('disabled')).toBeDefined()

    await wrapper.findAll('.toolbar button').find((b) => b.text().includes('Publish'))!.trigger('click')
    await flushPromises()
    expect(published).toEqual([{ revision: 1 }])
    expect(wrapper.get('.toolbar .badge').text()).toBe('Published')
    expect((wrapper.get('.published .url').element as HTMLInputElement).value).toBe(`${location.origin}/e-invite/sokha-dara-ab12`)
    wrapper.unmount()
  })

  it('saves unsaved changes first when publishing', async () => {
    const calls: string[] = []
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite({ revision: 3 }))),
      mswHttp.put(`${API_URL}/events/7/invite/`, () => {
        calls.push('save')
        return HttpResponse.json(invite({ revision: 4 }))
      }),
      mswHttp.post(`${API_URL}/events/7/invite/publish/`, async ({ request }) => {
        calls.push(`publish ${JSON.stringify(await request.json())}`)
        return HttpResponse.json(invite({ status: 'published', slug: 'x-1234', revision: 5 }))
      }),
    )
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    await wrapper.findAll('.panel label').find((l) => l.text().startsWith('Title'))!.get('input').setValue('Hi')
    await wrapper.findAll('.toolbar button').find((b) => b.text().includes('Publish'))!.trigger('click')
    await flushPromises()
    expect(calls).toEqual(['save', 'publish {"revision":4}'])
    wrapper.unmount()
  })

  it('shows locked bank QR codes read-only to someone who is not the event owner', async () => {
    const draft = defaultConfig()
    draft.content.bank_qrs = [{ image: 5, label: 'ABA · Sokha' }]
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () =>
        HttpResponse.json(invite({ draft, images: { '5': '/media/invites/7/qr.png' }, can_manage_bank_qrs: false })),
      ),
    )
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    const bank = wrapper.get('.bank-edit')
    expect(bank.text()).toContain('locked by the event owner')
    expect(bank.find('input[type="checkbox"]').exists()).toBe(false) // no lock toggle
    expect(bank.findAll('.bank-slot')).toHaveLength(1) // no empty slot to add another
    expect(bank.findAll('button')).toHaveLength(0) // no Change / Remove
    expect(bank.get('.bank-slot input:not([type="file"])').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('lets the event owner unlock the bank QR codes without losing unsaved changes', async () => {
    const sent: unknown[] = []
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite())),
      mswHttp.post(`${API_URL}/events/7/invite/bank-qr-lock/`, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.json(invite({ bank_qrs_locked: false }))
      }),
    )
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    const title = wrapper.findAll('.panel label').find((l) => l.text().startsWith('Title'))!.get('input')
    await title.setValue('Our Wedding Day')
    const lock = wrapper.get('.bank-edit input[type="checkbox"]')
    expect((lock.element as HTMLInputElement).checked).toBe(true)
    await lock.setValue(false)
    await flushPromises()
    expect(sent).toEqual([{ locked: false }])
    expect((wrapper.get('.bank-edit input[type="checkbox"]').element as HTMLInputElement).checked).toBe(false)
    expect((title.element as HTMLInputElement).value).toBe('Our Wedding Day') // the unsaved edit is kept
    wrapper.unmount()
  })
})

describe('InviteDesigner bank QR codes', () => {
  /** A valid KHQR for SOKHA CHAN (checksum right). */
  function khqr() {
    const field = (tag: string, value: string) => tag + String(value.length).padStart(2, '0') + value
    const body =
      field('00', '01') + field('01', '11') + field('29', field('00', 'sokha@aba')) + field('52', '5999') + field('53', '116') +
      field('58', 'KH') + field('59', 'SOKHA CHAN') + field('60', 'Phnom Penh') + '6304'
    return body + crc16(body)
  }

  async function pickBankQr(wrapper: ReturnType<typeof mount>) {
    const input = wrapper.get('.bank-slot input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [new File(['png'], 'aba.png', { type: 'image/png' })], configurable: true })
    await input.trigger('change')
    await flushPromises()
  }

  it('reads the KHQR from the picture, uploads both, and shows whose account it is', async () => {
    decodeQr.mockResolvedValue(khqr())
    server.use(mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite())))
    // (This test browser can't send a real multipart body, so the upload call itself is checked.)
    const uploadBankQr = vi
      .spyOn(invitesApi, 'uploadBankQr')
      .mockResolvedValue({ id: 9, url: 'http://x/api/bank-qrs/9:sig/', account_name: 'SOKHA CHAN' })
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    await pickBankQr(wrapper)
    expect(uploadBankQr).toHaveBeenCalledTimes(1)
    expect(uploadBankQr).toHaveBeenCalledWith(7, expect.any(Blob), khqr())
    const slot = wrapper.get('.bank-slot')
    expect(slot.get('img').attributes('src')).toBe('http://x/api/bank-qrs/9:sig/')
    expect(slot.get('.bank-account').text()).toContain('SOKHA CHAN')
    uploadBankQr.mockRestore()
    wrapper.unmount()
  })

  it('refuses a picture without a bank KHQR code, before uploading anything', async () => {
    decodeQr.mockResolvedValue('https://example.com/pay-me')
    server.use(mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite())))
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    await pickBankQr(wrapper) // any request would fail the test (unhandled requests are errors)
    expect(wrapper.get('.bank-slot').find('img').exists()).toBe(false)
    expect(toastSpy).toHaveBeenCalledWith(expect.stringContaining('No bank KHQR code could be read'), 'error')
    wrapper.unmount()
  })

  it('asks for an older, unprotected code to be uploaded again', async () => {
    const draft = defaultConfig()
    draft.content.bank_qrs = [{ image: 5, label: 'ABA' }]
    server.use(mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite({ draft, images: { '5': '/media/invites/7/qr.png' } }))))
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    expect(wrapper.get('.bank-legacy').text()).toContain('Upload this QR code again to protect it')
    wrapper.unmount()
  })
})

describe('InviteDesigner functions', () => {
  it('shows the opening first, then the functions, which switch on and reorder into the preview', async () => {
    let saved: { draft: ApiInvite['draft'] } | null = null
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite())),
      mswHttp.put(`${API_URL}/events/7/invite/`, async ({ request }) => {
        saved = (await request.json()) as { draft: ApiInvite['draft'] }
        return HttpResponse.json(invite({ draft: saved.draft, revision: 1 }))
      }),
      mswHttp.get(`${API_URL}/events/7/invite/rsvps/`, () => HttpResponse.json({ results: [], coming: 0, replies: 0, declined: 0 })),
      mswHttp.get(`${API_URL}/events/7/invite/wishes/`, () => HttpResponse.json({ results: [] })),
      mswHttp.get(`${API_URL}/events/7/invite/photos/`, () => HttpResponse.json({ results: [] })),
    )
    const wrapper = mount(Designer, { attachTo: document.body })
    await flushPromises()
    const sections = wrapper.findAll('.panel > details > summary').map((s) => s.text())
    expect(sections.slice(0, 2)).toEqual(['Opening animation', 'Functions'])

    const fn = (name: string) => wrapper.findAll('.function').find((f) => f.text().includes(name))!
    await fn('RSVP').get('input[type=checkbox]').setValue(true)
    await fn('Wishes').get('input[type=checkbox]').setValue(true)
    // Wishes up, past the outfit, then above the RSVP.
    await fn('Wishes').findAll('.order button')[0].trigger('click')
    await fn('Wishes').findAll('.order button')[0].trigger('click')
    expect(wrapper.findAll('.function .switch span').map((s) => s.text())).toEqual([
      'Wishes', 'RSVP (how many are coming)', 'Outfit colours', 'Photo hunter (guests upload photos)',
    ])
    await flushPromises()
    expect(wrapper.findAll('.preview section.feature').map((s) => s.attributes('id'))).toEqual(['invite-wishes', 'invite-rsvp'])
    // Guest replies have their own tab on the event page now.
    expect(wrapper.findAll('.panel > details > summary').some((s) => s.text().startsWith('Guest replies'))).toBe(false)

    await wrapper.findAll('.toolbar button').find((b) => b.text().includes('Save draft'))!.trigger('click')
    await flushPromises()
    expect(saved!.draft.features).toMatchObject({ order: ['wishes', 'rsvp', 'outfit', 'photos'], rsvp: { enabled: true }, wishes: { enabled: true } })
    wrapper.unmount()
  })
})

describe('InviteGuestReplies', () => {
  it('loads when its tab opens, shows the functions switched on and counts what waits for approval', async () => {
    const draft = defaultConfig()
    draft.features.wishes.enabled = true
    server.use(
      mswHttp.get(`${API_URL}/events/7/invite/`, () => HttpResponse.json(invite({ draft }))),
      mswHttp.get(`${API_URL}/events/7/invite/rsvps/`, () => HttpResponse.json({ results: [], coming: 0, replies: 0, declined: 0 })),
      mswHttp.get(`${API_URL}/events/7/invite/wishes/`, () =>
        HttpResponse.json({ results: [{ id: 1, name: 'Bopha', body: '<p>Congrats!</p>', approved: false, created_at: '2026-12-22T09:00:00Z' }] })),
      mswHttp.get(`${API_URL}/events/7/invite/photos/`, () => HttpResponse.json({ results: [] })),
    )
    const wrapper = mount(InviteGuestReplies, { props: { eventId: 7, active: false } })
    await flushPromises()
    expect(wrapper.find('[role=tab]').exists()).toBe(false)
    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(wrapper.findAll('[role=tab]').map((b) => b.text())).toEqual(['Wishes 1'])
    expect(wrapper.text()).toContain('Congrats!')
    expect(wrapper.emitted('waiting')!.at(-1)).toEqual([1])
  })
})

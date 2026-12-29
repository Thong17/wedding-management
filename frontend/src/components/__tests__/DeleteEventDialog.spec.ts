import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DeleteEventDialog from '@/components/DeleteEventDialog.vue'
import { useEventsStore } from '@/stores/events'

describe('DeleteEventDialog', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('deletes only once the event name is typed exactly', async () => {
    const store = useEventsStore()
    const remove = vi.spyOn(store, 'remove').mockResolvedValue(undefined)
    const w = mount(DeleteEventDialog, {
      props: { event: { id: 7, name: 'Sokha & Dara' }, open: true },
      attachTo: document.body,
    })
    await flushPromises()
    const input = document.body.querySelector<HTMLInputElement>('[data-testid="confirm-name"]')!
    const button = document.body.querySelector<HTMLButtonElement>('[data-testid="confirm-delete"]')!
    expect(button.disabled).toBe(true)

    for (const wrong of ['Sokha', 'sokha & dara', 'Sokha & Dara!']) {
      input.value = wrong
      input.dispatchEvent(new Event('input'))
      await flushPromises()
      expect(button.disabled, wrong).toBe(true)
    }

    input.value = '  Sokha & Dara '
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(button.disabled).toBe(false)
    button.click()
    await flushPromises()
    expect(remove).toHaveBeenCalledWith(7, 'Sokha & Dara')
    expect(w.emitted('deleted')).toHaveLength(1)
    w.unmount()
  })
})

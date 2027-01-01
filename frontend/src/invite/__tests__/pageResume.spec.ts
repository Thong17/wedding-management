import { afterEach, describe, expect, it, vi } from 'vitest'
import { onPageResume } from '@/invite/pageResume'

let state = 'visible'
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
const turn = (to: string) => {
  state = to
  document.dispatchEvent(new Event('visibilitychange'))
}
afterEach(() => turn('visible'))

describe('onPageResume', () => {
  it('calls back when the page shows again after being hidden, once each time', () => {
    const back = vi.fn()
    const stop = onPageResume(back)
    turn('visible')
    expect(back).not.toHaveBeenCalled() // never hidden
    turn('hidden')
    expect(back).not.toHaveBeenCalled()
    turn('visible')
    turn('visible')
    expect(back).toHaveBeenCalledTimes(1)
    stop()
    turn('hidden')
    turn('visible')
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('calls back when the browser brings the page back from its back/forward cache, not on a first load', () => {
    const back = vi.fn()
    const stop = onPageResume(back)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    expect(back).not.toHaveBeenCalled()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(back).toHaveBeenCalledTimes(1)
    stop()
  })
})

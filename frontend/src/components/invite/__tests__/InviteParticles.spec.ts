import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InviteParticles from '@/components/invite/InviteParticles.vue'

// A 2D context that counts the gradients made and the pictures stamped (jsdom draws nothing).
const made = { gradients: 0, stamps: 0 }
const gradient = () => {
  made.gradients++
  return { addColorStop() {} }
}
const context = () => ({
  createRadialGradient: gradient,
  createLinearGradient: gradient,
  drawImage: () => made.stamps++,
  clearRect() {}, fillRect() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, closePath() {},
  bezierCurveTo() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
  globalAlpha: 1, fillStyle: '',
})

beforeEach(() => {
  made.gradients = made.stamps = 0
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  HTMLCanvasElement.prototype.getContext = context as never
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 800 })
})
afterEach(() => {
  vi.useRealTimers()
  delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
})

describe('InviteParticles', () => {
  it('stamps ready-made shapes instead of making gradients on every frame', async () => {
    const wrapper = mount(InviteParticles, { props: { count: 60, kinds: ['glow', 'petals', 'stars', 'snow'] } })
    vi.advanceTimersByTime(20)
    const afterFirst = made.gradients
    expect(afterFirst).toBe(9) // the shapes, made once (the glow at 6 energies)
    vi.advanceTimersByTime(1000) // about 60 frames
    expect(made.gradients).toBe(afterFirst)
    expect(made.stamps).toBeGreaterThan(60 * 30)
    // A new colour: the shapes are made again, once.
    await wrapper.setProps({ color: '#ff0000' })
    vi.advanceTimersByTime(100)
    expect(made.gradients).toBe(afterFirst + 9)
    wrapper.unmount()
  })
})

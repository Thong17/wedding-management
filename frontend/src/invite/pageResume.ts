/**
 * Calls `callback` each time the page comes back after it was hidden: the guest returns to the tab or app, or turns
 * the screen back on, or the browser brings the page back from its back/forward cache. Meanwhile a phone may have
 * taken back the graphics memory of what was drawn (an iPhone does, after a while): a canvas or a decoded picture
 * then comes back as garbage, which stays until it is drawn again. Returns a function that stops listening.
 */
export function onPageResume(callback: () => void): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
  let hidden = document.visibilityState === 'hidden'
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') hidden = true
    else if (hidden) {
      hidden = false
      callback()
    }
  }
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) callback()
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pageshow', onShow)
  return () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pageshow', onShow)
  }
}

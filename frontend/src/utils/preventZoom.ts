/**
 * No page zoom on phones and tablets: the app and the invitation are laid out for the screen, and a pinch or
 * a double tap would leave them half zoomed.
 *
 * index.html's viewport (maximum-scale=1, user-scalable=no) stops it on Android, and `touch-action: pan-x
 * pan-y` (style.css) leaves fingers only scrolling, no pinch or double-tap zoom. iOS Safari ignores the
 * viewport's limits, so its own pinch gestures are cancelled here. (No touch or wheel listeners: those
 * would make the browser wait for script before every scroll.)
 */
export function preventZoom() {
  const cancel = (event: Event) => event.preventDefault()
  document.addEventListener('gesturestart', cancel, { passive: false })
  document.addEventListener('gesturechange', cancel, { passive: false })
}

import { ref } from 'vue'

/**
 * The guest's name, shared by the invitation's forms (RSVP, wishes, photos): typed once, it is filled in
 * everywhere, and kept in this browser so it is filled in again the next time an invitation is opened here.
 * Before the guest has typed one, the name from the invitation's link (if any) is used.
 */
const KEY = 'wms.guestName'
export const MAX_GUEST_NAME = 60

function read(): string {
  try {
    return (localStorage.getItem(KEY) ?? '').slice(0, MAX_GUEST_NAME)
  } catch {
    return ''
  }
}

/** What the guest typed: one value for every form on the page. */
export const guestName = ref(read())
/** Whether the name is settled (kept, or from the link): the forms then show it as a line, not a box. */
export const nameKnown = ref(!!guestName.value)

/** Keeps the name in this browser (an empty one forgets it). */
export function rememberGuestName(name: string) {
  guestName.value = name.trim().slice(0, MAX_GUEST_NAME)
  nameKnown.value = !!guestName.value
  try {
    if (guestName.value) localStorage.setItem(KEY, guestName.value)
    else localStorage.removeItem(KEY)
  } catch {
    // private browsing: shared on this page, only not remembered
  }
}

/** Fills in the link's name, unless the guest has one of their own. */
export function offerGuestName(fromLink: string) {
  if (guestName.value || !fromLink.trim()) return
  guestName.value = fromLink.trim().slice(0, MAX_GUEST_NAME)
  nameKnown.value = true
}

/** For tests: forget it. */
export function resetGuestName() {
  guestName.value = read()
  nameKnown.value = !!guestName.value
}

import { ref } from 'vue'
import { guestApi, type GuestWish } from '@/api/endpoints'

/**
 * The approved wishes, newest first, a page at a time: shown at the very bottom of the invitation
 * (InviteWishWall), and InviteCard shows that part only once there is one. One store per invitation.
 */
function create(slug: string) {
  const wishes = ref<GuestWish[]>([])
  const more = ref(false)
  const loading = ref(false)

  async function load(next = false) {
    if (loading.value || (next && !more.value)) return
    loading.value = true
    try {
      const page = await guestApi.wishes(slug, next ? wishes.value.at(-1)?.id : undefined)
      wishes.value = next ? [...wishes.value, ...page.results] : page.results
      more.value = page.more
    } catch {
      // shown again on the next visit; writing one still works
    } finally {
      loading.value = false
    }
  }
  let started = false
  function start() {
    if (started) return
    started = true
    void load()
  }
  return { wishes, more, loading, load, start }
}

export type GuestWishes = ReturnType<typeof create>
const stores = new Map<string, GuestWishes>()

export function useGuestWishes(slug: string): GuestWishes {
  let store = stores.get(slug)
  if (!store) stores.set(slug, (store = create(slug)))
  return store
}

/** For tests: start afresh. */
export function resetGuestWishes() {
  stores.clear()
}

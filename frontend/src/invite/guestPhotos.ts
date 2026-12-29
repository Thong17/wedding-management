import { computed, ref } from 'vue'
import { guestApi, type GuestPhoto, type OwnPhoto, type PhotoKey } from '@/api/endpoints'

/**
 * The photo hunter's photos, shared by its two places on the invitation: where guests add photos (InvitePhotos:
 * their own still under review) and the very bottom (InvitePhotoWall: the approved ones, in a row).
 *
 * The approved ones come a page at a time, newest first. The guest's own: each photo this browser sent left its
 * key here (localStorage), so the guest sees it at once, under review until the hosts approve it, and may delete it.
 */
const KEYS = (slug: string) => `wms.photos.${slug}`
const MAX_KEYS = 100

function readKeys(slug: string): PhotoKey[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEYS(slug)) ?? '[]')
    return Array.isArray(list) ? list.filter((k) => Number.isInteger(k?.id) && typeof k?.token === 'string') : []
  } catch {
    return []
  }
}
function writeKeys(slug: string, list: PhotoKey[]) {
  try {
    if (list.length) localStorage.setItem(KEYS(slug), JSON.stringify(list.slice(0, MAX_KEYS)))
    else localStorage.removeItem(KEYS(slug))
  } catch {
    // private browsing: shown on this page, only not remembered
  }
}

function create(slug: string) {
  const photos = ref<GuestPhoto[]>([])
  const more = ref(false)
  const loading = ref(false)
  const keys = ref<PhotoKey[]>(readKeys(slug))
  const mine = ref<OwnPhoto[]>([])
  const setKeys = (list: PhotoKey[]) => {
    keys.value = list
    writeKeys(slug, list)
  }

  const ownIds = computed(() => new Set(keys.value.map((k) => k.id)))
  const waiting = computed(() => mine.value.filter((p) => !p.approved))
  const approved = computed<OwnPhoto[]>(() => {
    const list = new Map<number, OwnPhoto>()
    for (const p of photos.value) list.set(p.id, { ...p, approved: true })
    for (const p of mine.value) if (p.approved) list.set(p.id, p)
    return [...list.values()].sort((a, b) => b.id - a.id)
  })

  async function load(next = false) {
    if (loading.value || (next && !more.value)) return
    loading.value = true
    try {
      const page = await guestApi.photos(slug, next ? photos.value.at(-1)?.id : undefined)
      photos.value = next ? [...photos.value, ...page.results] : page.results
      more.value = page.more
    } catch {
      // shown again on the next visit; adding photos still works
    } finally {
      loading.value = false
    }
  }
  async function loadMine() {
    if (!keys.value.length) return
    try {
      mine.value = await guestApi.myPhotos(slug, keys.value)
      // Those the hosts deleted: forgotten here too.
      const there = new Set(mine.value.map((p) => p.id))
      if (keys.value.some((k) => !there.has(k.id))) setKeys(keys.value.filter((k) => there.has(k.id)))
    } catch {
      // shown again on the next visit
    }
  }
  /** Just sent: shown at once, under review. */
  function sent(photo: OwnPhoto & { token: string }) {
    setKeys([{ id: photo.id, token: photo.token }, ...keys.value])
    const { token: _, ...shown } = photo
    mine.value = [shown, ...mine.value]
  }
  /** Deletes one of the guest's own; false if it couldn't (already gone counts as deleted). */
  async function remove(id: number) {
    const key = keys.value.find((k) => k.id === id)
    if (!key) return false
    try {
      await guestApi.deletePhoto(slug, key)
    } catch (error) {
      if ((error as { response?: { status?: number } }).response?.status !== 404) return false
    }
    setKeys(keys.value.filter((k) => k.id !== id))
    mine.value = mine.value.filter((p) => p.id !== id)
    photos.value = photos.value.filter((p) => p.id !== id)
    return true
  }

  // Loaded once, by whichever place shows first; and the guest's own again on coming back to the page (from
  // another app or tab), for what the hosts approved meanwhile.
  let started = false
  function start() {
    if (started) return
    started = true
    void load()
    void loadMine()
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void loadMine())
  }

  return { photos, more, loading, mine, ownIds, waiting, approved, load, loadMine, sent, remove, start }
}

export type GuestPhotos = ReturnType<typeof create>
const stores = new Map<string, GuestPhotos>()

/** The invitation's photos (one store per invitation, shared by its places on the page). */
export function useGuestPhotos(slug: string): GuestPhotos {
  let store = stores.get(slug)
  if (!store) stores.set(slug, (store = create(slug)))
  return store
}

/** For tests: start afresh. */
export function resetGuestPhotos() {
  stores.clear()
}

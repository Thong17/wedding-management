import axios from 'axios'
import { API_URL, http, tokens } from './http'
import type {
  ApiAssignment,
  ApiClient,
  ApiClientDocument,
  ApiEvent,
  ApiGift,
  ApiInvite,
  ApiPublicInvite,
  ApiGuest,
  ApiManagedUser,
  ApiOpening,
  ApiRole,
  ApiUser,
  ClientInput,
  DocumentInput,
  EventInput,
  EventReport,
  GuestInput,
  GuestListResponse,
  ManagedUserInput,
  OpeningInput,
  ProfileUpdate,
  RoleInput,
  SyncItemPayload,
  SyncItemResult,
} from './types'
import type { DecorMove, InviteConfig, OpeningScreenKey } from '@/invite/config'
import type { OpeningScreen } from '@/invite/openingScreen'

export const authApi = {
  async login(username: string, password: string): Promise<void> {
    const { data } = await axios.post(`${API_URL}/auth/token/`, { username, password }, { timeout: 15_000 })
    tokens.set(data.access, data.refresh)
  },
  /** Ends the refresh token on the server, so a copy of it can't be used. Never fails: the device logs out anyway. */
  async logout(refresh: string | null): Promise<void> {
    if (!refresh) return
    await axios.post(`${API_URL}/auth/logout/`, { refresh }, { timeout: 10_000 }).catch(() => undefined)
  },
  me: () => http.get<ApiUser>('/auth/me/').then((r) => r.data),
  /** The new password ends every other login; this device carries on with the new pair the server sends. */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const { data } = await http.post<{ access?: string; refresh?: string }>('/auth/password/', {
      current_password: currentPassword,
      new_password: newPassword,
    })
    if (data?.access) tokens.set(data.access, data.refresh)
  },
  updateMe(update: ProfileUpdate) {
    const form = new FormData()
    if (update.username !== undefined) form.append('username', update.username)
    if (update.avatar) form.append('avatar', update.avatar, 'avatar.jpg')
    else if (update.avatar === null) form.append('remove_avatar', 'true')
    return http.patch<ApiUser>('/auth/me/', form).then((r) => r.data)
  },
  /** Unauthenticated reachability check; `navigator.onLine` does not prove the API is up. */
  async health(): Promise<boolean> {
    try {
      await axios.get(`${API_URL}/health/`, { timeout: 5_000 })
      return true
    } catch {
      return false
    }
  },
}

export const eventsApi = {
  list: () => http.get<ApiEvent[]>('/events/').then((r) => r.data),
  get: (id: number) => http.get<ApiEvent>(`/events/${id}/`).then((r) => r.data),
  create: (data: EventInput) => http.post<ApiEvent>('/events/', data).then((r) => r.data),
  update: (id: number, data: Partial<EventInput>) => http.patch<ApiEvent>(`/events/${id}/`, data).then((r) => r.data),
  /** A soft delete; the server checks the event's name, typed by the organizer to confirm. */
  remove: (id: number, confirmName: string) => http.delete(`/events/${id}/`, { data: { confirm_name: confirmName } }),
  report: (id: number) => http.get<EventReport>(`/events/${id}/report/`).then((r) => r.data),
}

/** Customers on an event and their roles (client admins and the platform admin only). */
export const assignmentsApi = {
  list: (eventId: number) => http.get<ApiAssignment[]>(`/events/${eventId}/assignments/`).then((r) => r.data),
  add: (eventId: number, userId: number, roleId: number) =>
    http.post<ApiAssignment>(`/events/${eventId}/assignments/`, { user_id: userId, role_id: roleId }).then((r) => r.data),
  setRole: (eventId: number, id: number, roleId: number) =>
    http.patch<ApiAssignment>(`/events/${eventId}/assignments/${id}/`, { role_id: roleId }).then((r) => r.data),
  remove: (eventId: number, id: number) => http.delete(`/events/${eventId}/assignments/${id}/`),
}

export const rolesApi = {
  /** `client`: a client id (global roles + that client's), or 'global'. Omit for everything you can see. */
  list: (client?: number | 'global') =>
    http.get<ApiRole[]>('/roles/', { params: client != null ? { client } : undefined }).then((r) => r.data),
  create: (data: RoleInput) => http.post<ApiRole>('/roles/', data).then((r) => r.data),
  update: (id: number, data: Partial<RoleInput>) => http.patch<ApiRole>(`/roles/${id}/`, data).then((r) => r.data),
  remove: (id: number) => http.delete(`/roles/${id}/`),
}

export const usersApi = {
  /** Logins the signed-in admin can manage (a client admin sees only their own client's). */
  list: (params: { type?: 'client_admin' | 'customer'; client?: number | 'none'; active?: 0 | 1; search?: string } = {}) =>
    http.get<ApiManagedUser[]>('/users/', { params }).then((r) => r.data),
  create: (data: ManagedUserInput) => http.post<ApiManagedUser>('/users/', data).then((r) => r.data),
  update: (id: number, data: ManagedUserInput) => http.patch<ApiManagedUser>(`/users/${id}/`, data).then((r) => r.data),
  resetPassword: (id: number, password: string) => http.post(`/users/${id}/reset-password/`, { password }),
}

export const clientsApi = {
  list: (params: { status?: string; search?: string } = {}) => http.get<ApiClient[]>('/clients/', { params }).then((r) => r.data),
  get: (id: number) => http.get<ApiClient>(`/clients/${id}/`).then((r) => r.data),
  create: (data: ClientInput) => http.post<ApiClient>('/clients/', data).then((r) => r.data),
  update: (id: number, data: ClientInput) => http.patch<ApiClient>(`/clients/${id}/`, data).then((r) => r.data),
  remove: (id: number) => http.delete(`/clients/${id}/`),
}

/** A client's documents. Downloads go through the authenticated API: documents have no public link. */
export const documentsApi = {
  list: (clientId: number) => http.get<ApiClientDocument[]>(`/clients/${clientId}/documents/`).then((r) => r.data),
  create: (clientId: number, data: DocumentInput) =>
    http.post<ApiClientDocument>(`/clients/${clientId}/documents/`, documentForm(data)).then((r) => r.data),
  update: (clientId: number, id: number, data: Partial<DocumentInput>) =>
    http.patch<ApiClientDocument>(`/clients/${clientId}/documents/${id}/`, documentForm(data)).then((r) => r.data),
  remove: (clientId: number, id: number) => http.delete(`/clients/${clientId}/documents/${id}/`),
  download: (clientId: number, id: number) =>
    http.get<Blob>(`/clients/${clientId}/documents/${id}/download/`, { responseType: 'blob', timeout: 60_000 }).then((r) => r.data),
}

function documentForm(data: Partial<DocumentInput>): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(data)) {
    if (value instanceof File) form.append(key, value)
    else if (value != null) form.append(key, String(value))
  }
  // Blank dates must be sent as empty strings to clear them.
  for (const key of ['issued_on', 'expires_on'] as const) if (key in data && data[key] == null) form.append(key, '')
  return form
}

export const guestsApi = {
  list: (eventId: number, updatedSince?: string) =>
    http
      .get<GuestListResponse>(`/events/${eventId}/guests/`, {
        params: updatedSince ? { updated_since: updatedSince } : undefined,
      })
      .then((r) => r.data),
  create: (eventId: number, data: GuestInput) =>
    http.post<ApiGuest>(`/events/${eventId}/guests/`, data).then((r) => r.data),
  update: (eventId: number, id: number, data: Partial<GuestInput>) =>
    http.patch<ApiGuest>(`/events/${eventId}/guests/${id}/`, data).then((r) => r.data),
  remove: (eventId: number, id: number) => http.delete(`/events/${eventId}/guests/${id}/`),
  importCsv: (eventId: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return http
      .post<{ created: number; errors: { row: number; errors: Record<string, string[]> }[] }>(
        `/events/${eventId}/guests/import/`,
        form,
      )
      .then((r) => r.data)
  },
}

export const giftsApi = {
  list: (eventId: number) => http.get<ApiGift[]>(`/events/${eventId}/gifts/`).then((r) => r.data),
  get: (eventId: number, id: number) => http.get<ApiGift>(`/events/${eventId}/gifts/${id}/`).then((r) => r.data),
  /**
   * What all desks on the event share: guests with gifts (id + count), the event-wide total of gifts not
   * voided, and the latest gifts, newest first.
   */
  deskFeed: (eventId: number) =>
    http
      .get<{
        marks: { guest: number; count: number }[]
        // Both left out (null / empty) for logins not allowed to see other desks' gifts.
        totals?: { count: number; total: string } | null
        recent: ApiGift[]
      }>(`/events/${eventId}/desk-feed/`)
      .then((r) => r.data),
  /** Every gift on the event from all desks, newest first (voided ones included), for the desk's tabs. */
  deskGifts: (eventId: number) => http.get<ApiGift[]>(`/events/${eventId}/desk-gifts/`).then((r) => r.data),
  update: (eventId: number, id: number, data: Partial<Pick<ApiGift, 'amount' | 'method' | 'item' | 'note'>> & { updated_at: string }) =>
    http.patch<ApiGift>(`/events/${eventId}/gifts/${id}/`, data).then((r) => r.data),
  void: (eventId: number, id: number, updatedAt: string) =>
    http.post<ApiGift>(`/events/${eventId}/gifts/${id}/void/`, { updated_at: updatedAt }).then((r) => r.data),
  sync: (transactions: SyncItemPayload[]) =>
    http.post<{ results: SyncItemResult[] }>('/gifts/sync/', { transactions }).then((r) => r.data),
}

/** The event's e-invite: the draft being designed, publishing it, and its pictures. */
export const invitesApi = {
  get: (eventId: number) => http.get<ApiInvite>(`/events/${eventId}/invite/`).then((r) => r.data),
  save: (eventId: number, data: { draft: InviteConfig; slug?: string | null; revision: number }) =>
    http.put<ApiInvite>(`/events/${eventId}/invite/`, data).then((r) => r.data),
  publish: (eventId: number, revision: number) =>
    http.post<ApiInvite>(`/events/${eventId}/invite/publish/`, { revision }).then((r) => r.data),
  unpublish: (eventId: number) => http.post<ApiInvite>(`/events/${eventId}/invite/unpublish/`).then((r) => r.data),
  /** Lock or unlock the bank QR codes (event owners only). */
  setBankQrLock: (eventId: number, locked: boolean) =>
    http.post<ApiInvite>(`/events/${eventId}/invite/bank-qr-lock/`, { locked }).then((r) => r.data),
  uploadImage(eventId: number, image: Blob) {
    const form = new FormData()
    form.append('image', image, image.type === 'image/png' ? 'image.png' : 'image.jpg')
    return http.post<{ id: number; url: string }>(`/events/${eventId}/invite/images/`, form, { timeout: 60_000 }).then((r) => r.data)
  },
  /** A bank QR code for gifts: its picture and the KHQR text read from it (checked by the server). */
  uploadBankQr(eventId: number, image: Blob, payload: string) {
    const form = new FormData()
    form.append('image', image, image.type === 'image/png' ? 'qr.png' : 'qr.jpg')
    form.append('payload', payload)
    return http
      .post<{ id: number; url: string; account_name: string }>(`/events/${eventId}/invite/bank-qrs/`, form, { timeout: 60_000 })
      .then((r) => r.data)
  },
  /** An SVG drawing for the Custom frame design; the server returns it cleaned, as `markup`. */
  uploadOrnament(eventId: number, svg: File) {
    const form = new FormData()
    form.append('svg', svg, svg.name || 'ornament.svg')
    return http.post<{ id: number; url: string; markup: string }>(`/events/${eventId}/invite/ornaments/`, form, { timeout: 60_000 }).then((r) => r.data)
  },
  /** A song for the background music: MP3, M4A, OGG or WAV, checked by the server. */
  uploadAudio(eventId: number, song: File) {
    const form = new FormData()
    form.append('audio', song, song.name)
    return http.post<{ id: number; url: string }>(`/events/${eventId}/invite/audio/`, form, { timeout: 120_000 }).then((r) => r.data)
  },
  /** A published invitation, for guests: no login, so not through the signed-in client. */
  public: (slug: string, timeout = 15_000) =>
    axios.get<ApiPublicInvite>(`${API_URL}/public/invites/${encodeURIComponent(slug)}/`, { timeout }).then((r) => r.data),
}

/** A wish guests see (its body: sanitised HTML, see invite/richtext.ts). */
export interface GuestWish {
  id: number
  name: string
  body: string
  created_at: string
}
export interface GuestPhoto {
  id: number
  name: string
  /** The copy guests see full size (at most 2048 px). */
  url: string
  /** The grid's copy (at most 640 px; the full-size one for photos sent before there were these). */
  thumb: string
  /** A tiny copy (a data: URL) shown blurred while the grid's loads; '' when there is none. */
  blur: string
  width: number
  height: number
  created_at: string
}
export interface GuestPage<T> {
  results: T[]
  more: boolean
}
export interface RsvpReply {
  id: number
  name: string
  count: number
  updated_at: string
}
export interface RsvpSummary {
  results: RsvpReply[]
  /** How many people are coming, in all. */
  coming: number
  replies: number
  /** Replies of 0: can't come. */
  declined: number
}
export type ModeratedWish = GuestWish & { approved: boolean }
export type ModeratedPhoto = GuestPhoto & { approved: boolean; original_type: string }
/** A photo as the guest who sent it sees it: waiting for approval or not. */
export type OwnPhoto = GuestPhoto & { approved: boolean }
/** What the guest's browser keeps of a photo it sent: the key that shows it to them and lets them delete it. */
export interface PhotoKey {
  id: number
  token: string
}

const publicUrl = (slug: string, what: string) => `${API_URL}/public/invites/${encodeURIComponent(slug)}/${what}/`

/**
 * The invitation's functions, for guests (no login, so not through the signed-in client): replying to the RSVP,
 * the wishes and photos (approved ones), and sending a wish or a photo (shown once the hosts approve it).
 */
export const guestApi = {
  rsvp: (slug: string, data: { name: string; count: number; token?: string | null }) =>
    axios.post<{ token: string; name: string; count: number }>(publicUrl(slug, 'rsvp'), data, { timeout: 20_000 }).then((r) => r.data),
  wishes: (slug: string, before?: number) =>
    axios.get<GuestPage<GuestWish>>(publicUrl(slug, 'wishes'), { params: before ? { before } : {}, timeout: 15_000 }).then((r) => r.data),
  sendWish: (slug: string, data: { name: string; body: string }) =>
    axios.post(publicUrl(slug, 'wishes'), data, { timeout: 20_000 }),
  photos: (slug: string, before?: number) =>
    axios.get<GuestPage<GuestPhoto>>(publicUrl(slug, 'photos'), { params: before ? { before } : {}, timeout: 15_000 }).then((r) => r.data),
  /** The photo as taken, and the smaller copy guests will see (drawn in the browser). */
  sendPhoto(
    slug: string,
    photo: { original: File; display: Blob; thumb?: Blob; blur?: string; width: number; height: number; name: string },
    onProgress?: (fraction: number) => void,
  ) {
    const form = new FormData()
    form.append('original', photo.original, photo.original.name || 'photo')
    form.append('display', photo.display, photo.display.type === 'image/jpeg' ? 'photo.jpg' : 'photo.webp')
    if (photo.thumb) form.append('thumb', photo.thumb, photo.thumb.type === 'image/jpeg' ? 'thumb.jpg' : 'thumb.webp')
    if (photo.blur) form.append('blur', photo.blur)
    form.append('width', String(photo.width))
    form.append('height', String(photo.height))
    form.append('name', photo.name)
    return axios
      .post<OwnPhoto & { token: string }>(publicUrl(slug, 'photos'), form, {
        timeout: 10 * 60_000,
        onUploadProgress: (e) => e.total && onProgress?.(e.loaded / e.total),
      })
      .then((r) => r.data)
  },
  /** The guest's own photos (by the keys this browser kept): waiting for approval or approved, those still there. */
  myPhotos: (slug: string, photos: PhotoKey[]) =>
    axios.post<{ results: OwnPhoto[] }>(publicUrl(slug, 'photos/mine'), { photos }, { timeout: 15_000 }).then((r) => r.data.results),
  /** The guest deletes a photo of their own. */
  deletePhoto: (slug: string, photo: PhotoKey) =>
    axios.delete(publicUrl(slug, `photos/${photo.id}`), { data: { token: photo.token }, timeout: 15_000 }),
}

/** What guests sent through the invitation's functions, for whoever designs it: to see and to approve. */
export const guestRepliesApi = {
  rsvps: (eventId: number) => http.get<RsvpSummary>(`/events/${eventId}/invite/rsvps/`).then((r) => r.data),
  removeRsvp: (eventId: number, id: number) => http.delete(`/events/${eventId}/invite/rsvps/${id}/`),
  wishes: (eventId: number) => http.get<{ results: ModeratedWish[] }>(`/events/${eventId}/invite/wishes/`).then((r) => r.data.results),
  approveWish: (eventId: number, id: number, approved: boolean) =>
    http.patch<ModeratedWish>(`/events/${eventId}/invite/wishes/${id}/`, { approved }).then((r) => r.data),
  removeWish: (eventId: number, id: number) => http.delete(`/events/${eventId}/invite/wishes/${id}/`),
  photos: (eventId: number) => http.get<{ results: ModeratedPhoto[] }>(`/events/${eventId}/invite/photos/`).then((r) => r.data.results),
  approvePhoto: (eventId: number, id: number, approved: boolean) =>
    http.patch<ModeratedPhoto>(`/events/${eventId}/invite/photos/${id}/`, { approved }).then((r) => r.data),
  removePhoto: (eventId: number, id: number) => http.delete(`/events/${eventId}/invite/photos/${id}/`),
  /** The photo as the guest took it (signed in, so fetched here and saved from memory). */
  original: (eventId: number, id: number) =>
    http.get<Blob>(`/events/${eventId}/invite/photos/${id}/original/`, { responseType: 'blob', timeout: 5 * 60_000 }).then((r) => r.data),
}

type OpeningLayer = 'background' | 'left' | 'right' | 'idle'
/** The file extension for a picture to send (the server judges it by its content). */
const pictureExt = (image: Blob) =>
  image.type === 'image/png' ? 'png' : image.type === 'image/jpeg' ? 'jpg' : image.type === 'image/gif' ? 'gif' : 'webp'

/**
 * The platform's library of opening animations. Anyone signed in lists the ready, offered ones (the invite
 * designer's choices); the platform admin sees all and changes them.
 */
/** Where a version's end scene is changed: the animation's own (the phone's), or its tablet's or laptop's. */
const versionPath = (id: number, screen: OpeningScreen) => (screen === 'phone' ? `/openings/${id}` : `/openings/${id}/screens/${screen}`)
export const openingsApi = {
  list: () => http.get<ApiOpening[]>('/openings/').then((r) => r.data),
  get: (id: number) => http.get<ApiOpening>(`/openings/${id}/`).then((r) => r.data),
  create: (data: OpeningInput) => http.post<ApiOpening>('/openings/', data).then((r) => r.data),
  update: (id: number, data: OpeningInput) => http.patch<ApiOpening>(`/openings/${id}/`, data).then((r) => r.data),
  remove: (id: number) => http.delete(`/openings/${id}/`),
  /** Frame `n` (0 first), already converted (WebP or JPEG). Sending it again replaces it. */
  uploadFrame(id: number, n: number, frame: Blob, signal?: AbortSignal) {
    const form = new FormData()
    form.append('frame', frame, frame.type === 'image/jpeg' ? `f${n}.jpg` : `f${n}.webp`)
    return http.put(`/openings/${id}/frames/${n}/`, form, { timeout: 60_000, signal })
  },
  /** The end scene's background, left or right decoration (of the phone's version, or `screen`'s). */
  uploadLayer(id: number, layer: OpeningLayer, image: Blob, screen: OpeningScreen = 'phone') {
    const form = new FormData()
    form.append('image', image, `${layer}.${pictureExt(image)}`)
    return http.put<ApiOpening>(`${versionPath(id, screen)}/layers/${layer}/`, form, { timeout: 60_000 }).then((r) => r.data)
  },
  /** Frame `n` of a layer's new animation, sent as the set `token` (WebP or PNG). */
  uploadLayerFrame(id: number, layer: OpeningLayer, token: string, n: number, frame: Blob, signal?: AbortSignal, screen: OpeningScreen = 'phone') {
    const form = new FormData()
    form.append('frame', frame, `f${n}.${pictureExt(frame)}`)
    return http.put(`${versionPath(id, screen)}/layers/${layer}/frames/${token}/${n}/`, form, { timeout: 60_000, signal })
  },
  /** The layer becomes the animation `token` (every frame sent); `image` is its frame 0, its still. */
  finishLayer(id: number, layer: OpeningLayer, token: string, durations: number[], image: Blob, screen: OpeningScreen = 'phone') {
    const form = new FormData()
    form.append('token', token)
    form.append('durations', JSON.stringify(durations))
    form.append('image', image, `${layer}.${pictureExt(image)}`)
    return http.post<ApiOpening>(`${versionPath(id, screen)}/layers/${layer}/finish/`, form, { timeout: 60_000 }).then((r) => r.data)
  },
  /** How an animated layer plays (loops 0: forever; smooth: forward then back), and how the left or right
   * decoration comes in and goes (the same on every screen). */
  setLayer: (id: number, layer: OpeningLayer, data: { loops?: number; smooth?: boolean; enter?: DecorMove; exit?: DecorMove; front?: boolean }, screen: OpeningScreen = 'phone') =>
    http.patch<ApiOpening>(`${versionPath(id, screen)}/layers/${layer}/`, data).then((r) => r.data),
  removeLayer: (id: number, layer: OpeningLayer, screen: OpeningScreen = 'phone') =>
    http.delete<ApiOpening>(`${versionPath(id, screen)}/layers/${layer}/`).then((r) => r.data),
  /** Frame `n` of a tablet or laptop version's new frames, sent as the set `token` (WebP or JPEG). */
  uploadScreenFrame(id: number, screen: OpeningScreenKey, token: string, n: number, frame: Blob, signal?: AbortSignal) {
    const form = new FormData()
    form.append('frame', frame, frame.type === 'image/jpeg' ? `f${n}.jpg` : `f${n}.webp`)
    return http.put(`/openings/${id}/screens/${screen}/frames/${token}/${n}/`, form, { timeout: 60_000, signal })
  },
  /** The version plays the frames `token` (every one sent); the frames it had go, its end scene stays. */
  finishScreen: (id: number, screen: OpeningScreenKey, data: { token: string; frame_count: number; width: number; height: number }) =>
    http.post<ApiOpening>(`/openings/${id}/screens/${screen}/finish/`, data, { timeout: 60_000 }).then((r) => r.data),
  /** Remove a tablet or laptop version (that screen then plays the nearest version left). */
  removeScreen: (id: number, screen: OpeningScreenKey) => http.delete<ApiOpening>(`/openings/${id}/screens/${screen}/`).then((r) => r.data),
  finish: (id: number) => http.post<ApiOpening>(`/openings/${id}/finish/`).then((r) => r.data),
}

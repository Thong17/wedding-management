/**
 * Whether the server refuses a protected bank QR code (409: its picture or record was changed). Asked when
 * its picture fails to load, so that only a real refusal is shown as "could not be verified", not a
 * network hiccup or the browser blocking the picture for another reason.
 */
export async function bankQrRefused(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { cache: 'no-store' })
    return response.status === 409
  } catch {
    return false // offline or unreachable: nothing to say about the code itself
  }
}

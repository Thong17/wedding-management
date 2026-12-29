/**
 * The text of the QR code in a picture (a bank KHQR screenshot), read in the browser; null if no QR code
 * can be found. The library is only loaded when a picture is read.
 */
export async function decodeQrImage(file: File): Promise<string | null> {
  const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode')
  // The library wants an element of its own to work in, even for a file; an invisible one is enough.
  const host = document.createElement('div')
  host.id = `qr-decode-${Math.random().toString(36).slice(2)}`
  host.style.display = 'none'
  document.body.appendChild(host)
  try {
    const reader = new Html5Qrcode(host.id, { verbose: false, formatsToSupport: [F.QR_CODE] })
    return await reader.scanFile(file, false)
  } catch {
    return null
  } finally {
    host.remove()
  }
}

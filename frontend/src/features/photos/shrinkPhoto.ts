/**
 * A phone photo can be 5 to 15 MB. The server refuses more than 8 MB, and sending that much over a mobile connection is
 * slow and costs the technician's data. So the phone makes the photo smaller first: at most 2000 pixels on the longest side
 * (the same size the server saves it at) as a JPEG. The server still checks and re-saves every photo itself; this is only
 * a courtesy. If anything goes wrong here, the original photo is sent unchanged and the server decides.
 */
export const MAX_SIDE = 2000
const JPEG_QUALITY = 0.85
/** A photo already this small and this ordinary is sent as it is. */
const SMALL_ENOUGH_BYTES = 1_500_000

/** The size to draw at: no bigger than the limit on the longest side, never enlarged. */
export function targetSize(width: number, height: number, limit = MAX_SIDE): { width: number; height: number; scaled: boolean } {
  const longest = Math.max(width, height)
  if (longest <= limit) return { width, height, scaled: false }
  const scale = limit / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scaled: true }
}

export async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    if (typeof createImageBitmap !== 'function') return file
    // "from-image" turns a sideways phone photo upright, exactly as the server will.
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try {
      const size = targetSize(bitmap.width, bitmap.height)
      if (!size.scaled && file.size <= SMALL_ENOUGH_BYTES && file.type === 'image/jpeg') return file
      const canvas = document.createElement('canvas')
      canvas.width = size.width
      canvas.height = size.height
      const context = canvas.getContext('2d')
      if (!context) return file
      context.drawImage(bitmap, 0, 0, size.width, size.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
      // Use the new picture only if it really is smaller than what the phone gave us.
      return blob && blob.size > 0 && (size.scaled || blob.size < file.size) ? blob : file
    } finally {
      bitmap.close()
    }
  } catch {
    return file
  }
}

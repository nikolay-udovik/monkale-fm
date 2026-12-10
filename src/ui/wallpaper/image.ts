// Preparing the user's picture: shrink it so it is cheap to store and to paint.

/** The longest side of a stored picture, in pixels. */
export const MAX_EDGE = 2560

/** The size to scale a w x h picture to so its long edge is at most `max`. Never scales up. */
export function fitSize(w: number, h: number, max = MAX_EDGE): { w: number; h: number } {
  const long = Math.max(w, h)
  if (long <= max || long <= 0) return { w, h }
  const k = max / long
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

/** Decode `file`, scale it down to at most MAX_EDGE on the long edge and re-encode it as JPEG. Throws when it is not a readable image. */
export async function downscaleImage(file: Blob, max = MAX_EDGE): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('that is not an image file')
  const bmp = await createImageBitmap(file)
  try {
    const { w, h } = fitSize(bmp.width, bmp.height, max)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const g = canvas.getContext('2d')
    if (!g) throw new Error('canvas is not available')
    g.fillStyle = '#000'
    g.fillRect(0, 0, w, h)
    g.drawImage(bmp, 0, 0, w, h)
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (!out) throw new Error('could not encode the picture')
    return out
  } finally {
    bmp.close()
  }
}

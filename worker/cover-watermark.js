/** Bake the preview mark into a cover until the card has been sent. */

export const COVER_WATERMARK_TEXT = 'card-genie.com'
export const COVER_WATERMARK_JPEG_QUALITY = 86

export const shouldWatermarkCover = (sent) => !sent

export const watermarkCoverBytes = async (bytes) => {
  if (!bytes?.byteLength) {
    throw new Error('Cover image is empty.')
  }

  const { PhotonImage, Rgba, draw_text_with_color } = await import('@cf-wasm/photon/workerd')
  const image = PhotonImage.new_from_byteslice(bytes)

  try {
    const width = image.get_width()
    const height = image.get_height()
    const fontSize = Math.max(18, Math.round(Math.min(width, height) / 20))
    const stepX = Math.max(190, Math.round(fontSize * 9.2))
    const stepY = Math.max(72, Math.round(fontSize * 3.4))

    for (let row = 0, y = Math.round(stepY * 0.55); y < height + stepY; row += 1, y += stepY) {
      const offset = (row % 2) * Math.round(stepX / 2)
      for (let x = -Math.round(stepX * 0.2) + offset; x < width; x += stepX) {
        const left = Math.round(x)
        const top = Math.round(y)
        // Photon takes ownership of each color value, so each stamp needs a new one.
        draw_text_with_color(image, COVER_WATERMARK_TEXT, left + 1, top + 1, fontSize, new Rgba(49, 95, 91, 170))
        draw_text_with_color(image, COVER_WATERMARK_TEXT, left, top, fontSize, new Rgba(255, 255, 255, 180))
      }
    }

    // Copy before free: Photon can keep the JPEG buffer borrowed until the image is released.
    return new Uint8Array(image.get_bytes_jpeg(COVER_WATERMARK_JPEG_QUALITY))
  } finally {
    try {
      image.free()
    } catch {
      // A failed free should not hide a cover that was already marked.
    }
  }
}

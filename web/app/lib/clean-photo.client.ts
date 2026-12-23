const QUALITY = 0.88;

/**
 * A picture drawn again in this browser, turned upright and no larger than a page needs: what
 * the camera wrote into the file (where and when it was taken, on which phone) and the sender's
 * file name stay behind. Throws when the file can't be read as a picture.
 */
export async function cleanPhoto(
  file: File,
  {
    maxSide = 2400,
    type = 'image/webp',
  }: {
    /** The longest side it is kept at, in pixels. */
    maxSide?: number;
    /** JPEG is small in every browser, but see-through parts turn white. */
    type?: 'image/webp' | 'image/jpeg';
  } = {},
): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw pictures');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // WebP keeps see-through parts; a browser that can't write it gives a PNG.
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, type, QUALITY),
    );
    if (!blob) throw new Error('The picture could not be written');
    return new File([blob], 'picture', { type: blob.type });
  } finally {
    bitmap.close();
  }
}

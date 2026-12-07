/**
 * Foto normalisieren: EXIF-Drehung anwenden (createImageBitmap macht das standardmäßig),
 * auf eine vernünftige Größe bringen und als JPEG ablegen.
 */
export interface PreparedImage {
  photo: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

const MAX_SIDE = 3000; // genug Auflösung für verblasste Belege, ~1–2 MB
const THUMB_SIDE = 320;

async function render(bitmap: ImageBitmap, maxSide: number, quality: number) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { blob, w, h };
}

export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const main = await render(bitmap, MAX_SIDE, 0.88);
    const thumb = await render(bitmap, THUMB_SIDE, 0.75);
    return { photo: main.blob, thumb: thumb.blob, width: main.w, height: main.h };
  } finally {
    bitmap.close();
  }
}

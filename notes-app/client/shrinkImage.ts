import { MAX_IMAGE } from '../src/image-limits.ts';

const SMALL = 300_000;
const MAX_SIDE = 2000;

/** Makes a picture small enough to store. Re-encoding also removes hidden details such as where a photo was taken. */
export async function shrinkImage(file: File): Promise<Blob> {
  // Re-encoding would keep only the first frame of an animation.
  if (file.type === 'image/gif') {
    if (file.size > MAX_IMAGE) throw new Error('GIFs can be at most 1.4 MB.');
    return file;
  }
  if (file.size <= SMALL && (file.type === 'image/png' || file.type === 'image/webp')) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This type of image is not supported. Try PNG or JPEG.');
  }
  for (let side = MAX_SIDE; side >= 500; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await encode(canvas);
    if (blob && blob.size <= MAX_IMAGE) return blob;
  }
  throw new Error('This image could not be made small enough.');
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const as = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  const webp = await as('image/webp');
  return webp?.type === 'image/webp' ? webp : as('image/jpeg'); // Safari cannot write WebP
}

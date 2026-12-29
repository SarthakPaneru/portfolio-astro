import { gitBlobSha } from './github.ts';
import { MAX_IMAGE } from './image-limits.ts';

const MAX_TOTAL = 300_000_000; // about 400 MB as base64, leaving room for notes in the free 500 MB

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};
const NAME = /^([0-9a-f]{40})\.(?:png|jpg|gif|webp)$/;

export class ImageError extends Error {
  readonly status: 413 | 415 | 507;

  constructor(status: 413 | 415 | 507, message: string) {
    super(message);
    this.status = status;
  }
}

export const imageName = (image: { id: string; type: string }) => `${image.id}.${EXTENSIONS[image.type]}`;
export const imageId = (name: string) => NAME.exec(name)?.[1] ?? null;

/** Stores an image and returns its name. Storing the same image again changes nothing. */
export async function storeImage(env: Env, owner: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (bytes.length > MAX_IMAGE) throw new ImageError(413, 'The image is too large.');
  const type = detectType(bytes);
  if (!type) throw new ImageError(415, 'Only PNG, JPEG, GIF and WebP images are supported.');

  const total = await env.DB.prepare('SELECT coalesce(sum(size), 0) AS total FROM images').first<number>('total');
  if (total! + bytes.length > MAX_TOTAL) throw new ImageError(507, 'The space for images is full.');

  const id = await gitBlobSha(bytes);
  await env.DB.prepare(
    `INSERT INTO images (id, owner_subject, type, size, created_at, data) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET unused_since = NULL`,
  )
    .bind(id, owner, type, bytes.length, Date.now(), bytes.toBase64())
    .run();
  return imageName({ id, type });
}

export const readImage = (env: Env, owner: string, id: string) =>
  env.DB.prepare('SELECT type, data FROM images WHERE id = ? AND owner_subject = ?')
    .bind(id, owner)
    .first<{ type: string; data: string }>();

/** Trusts the bytes, not the name or header. SVG is left out on purpose, because it can contain scripts. */
function detectType(bytes: Uint8Array): string | null {
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(text)) return 'image/gif';
  if (/^RIFF[^]{4}WEBP/.test(text)) return 'image/webp';
  return null;
}

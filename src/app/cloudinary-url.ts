/** Cloudinary account that product images are uploaded to. */
export const CLOUDINARY_CLOUD_NAME = 'gpxkndlb';

const UPLOAD_PREFIX = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/`;

/** True for an image URL delivered by this store's Cloudinary account. */
export function isCloudinaryUrl(url: string | null | undefined): url is string {
  return !!url && url.startsWith(UPLOAD_PREFIX);
}

const TRANSFORM_KEYS = new Set(['a', 'ar', 'b', 'bo', 'c', 'co', 'dpr', 'e', 'f', 'fl', 'g', 'h', 'l', 'o', 'pg', 'q', 'r', 't', 'w', 'x', 'y', 'z']);

/** True when the first path segment after /upload/ is a transformation (e.g. f_auto,w_400). */
function hasTransformation(segment: string): boolean {
  if (!segment || segment.includes('.')) return false;
  return segment.split(',').every((part) => {
    const key = part.split('_')[0];
    return part.includes('_') && TRANSFORM_KEYS.has(key);
  });
}

/**
 * Adds f_auto,q_auto (and an optional width limit) to a Cloudinary delivery URL.
 * Any other URL (Supabase Storage, local assets, data: URLs) is returned unchanged,
 * as is a Cloudinary URL that already carries a transformation.
 */
export function cloudinaryUrl(url: string | null | undefined, width?: number): string {
  if (!url) return url ?? '';
  if (!isCloudinaryUrl(url)) return url;
  const rest = url.slice(UPLOAD_PREFIX.length);
  if (hasTransformation(rest.split('/')[0])) return url;
  const parts = ['f_auto', 'q_auto'];
  if (width && Number.isFinite(width) && width > 0) parts.push(`w_${Math.round(width)}`, 'c_limit');
  return `${UPLOAD_PREFIX}${parts.join(',')}/${rest}`;
}

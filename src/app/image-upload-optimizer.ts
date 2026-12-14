/**
 * Client-side image optimisation for admin uploads (perf-fixes step 6).
 *
 * Before upload, images are scaled so their longest side is at most MAX_UPLOAD_DIMENSION and
 * re-encoded as WebP. The storefront displays product images at <= 800 CSS px and bundle banners at
 * <= 1600 px, so 1600 px covers 2x screens. If the browser cannot decode the file or cannot encode
 * WebP, or if re-encoding would not help, the ORIGINAL file is uploaded unchanged (same behaviour as
 * before this change), so the admin flow never breaks because of optimisation.
 */
export const MAX_UPLOAD_DIMENSION = 1600;
export const WEBP_QUALITY = 0.82;
/** One year; upload paths are random UUIDs, so a replaced image always gets a new URL. */
export const UPLOAD_CACHE_CONTROL_SECONDS = '31536000';

export interface TargetSize {
  width: number;
  height: number;
  resized: boolean;
}

/** Scales (width, height) down so the longest side is <= max. Never upscales. */
export function targetSize(width: number, height: number, max = MAX_UPLOAD_DIMENSION): TargetSize {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= max) return { width, height, resized: false };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/** Modern formats that are not worth re-encoding unless they also need resizing. */
export function isEfficientFormat(mimeType: string): boolean {
  return mimeType === 'image/webp' || mimeType === 'image/avif';
}

/**
 * Decides whether the re-encoded blob should replace the original.
 * Keeps the original when the encoder did not produce WebP (old browsers fall back to PNG),
 * or when nothing was resized and the WebP is not smaller.
 */
export function shouldUseOptimized(
  original: { type: string; size: number },
  optimized: { type: string; size: number } | null,
  resized: boolean,
): boolean {
  if (!optimized || optimized.type !== 'image/webp' || optimized.size <= 0) return false;
  if (resized) return true;
  return optimized.size < original.size;
}

export interface PreparedUpload {
  blob: Blob;
  contentType: string;
  extension: string;
  optimized: boolean;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

function keepOriginal(file: File): PreparedUpload {
  return { blob: file, contentType: file.type, extension: EXTENSIONS[file.type] ?? 'bin', optimized: false };
}

async function encodeWebp(bitmap: ImageBitmap, width: number, height: number): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.convertToBlob({ type: 'image/webp', quality: WEBP_QUALITY });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY));
}

/** Returns what to upload: an optimised WebP when it helps, otherwise the original file. */
export async function prepareImageForUpload(file: File): Promise<PreparedUpload> {
  if (typeof createImageBitmap !== 'function') return keepOriginal(file);
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const size = targetSize(bitmap.width, bitmap.height);
    if (!size.resized && isEfficientFormat(file.type)) return keepOriginal(file);
    const webp = await encodeWebp(bitmap, size.width, size.height);
    if (!webp || !shouldUseOptimized(file, webp, size.resized)) return keepOriginal(file);
    return { blob: webp, contentType: 'image/webp', extension: 'webp', optimized: true };
  } catch {
    return keepOriginal(file);
  } finally {
    bitmap?.close();
  }
}

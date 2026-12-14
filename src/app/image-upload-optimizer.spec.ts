import { describe, expect, it } from 'vitest';
import { isEfficientFormat, MAX_UPLOAD_DIMENSION, shouldUseOptimized, targetSize } from './image-upload-optimizer';

describe('image upload optimizer', () => {
  it('keeps images that already fit', () => {
    expect(targetSize(1080, 1080)).toEqual({ width: 1080, height: 1080, resized: false });
    expect(targetSize(MAX_UPLOAD_DIMENSION, 500)).toEqual({ width: 1600, height: 500, resized: false });
  });

  it('scales the longest side down to the max and keeps the aspect ratio', () => {
    expect(targetSize(1920, 600)).toEqual({ width: 1600, height: 500, resized: true });
    expect(targetSize(3000, 4000)).toEqual({ width: 1200, height: 1600, resized: true });
  });

  it('never upscales', () => {
    expect(targetSize(40, 40).resized).toBe(false);
  });

  it('treats WebP/AVIF as efficient, JPEG/PNG as not', () => {
    expect(isEfficientFormat('image/webp')).toBe(true);
    expect(isEfficientFormat('image/avif')).toBe(true);
    expect(isEfficientFormat('image/png')).toBe(false);
    expect(isEfficientFormat('image/jpeg')).toBe(false);
  });

  it('falls back to the original when the browser did not encode WebP', () => {
    expect(shouldUseOptimized({ type: 'image/png', size: 1000 }, { type: 'image/png', size: 10 }, true)).toBe(false);
    expect(shouldUseOptimized({ type: 'image/png', size: 1000 }, null, true)).toBe(false);
  });

  it('uses the WebP when resized, or when it is smaller', () => {
    expect(shouldUseOptimized({ type: 'image/jpeg', size: 100 }, { type: 'image/webp', size: 200 }, true)).toBe(true);
    expect(shouldUseOptimized({ type: 'image/png', size: 1000 }, { type: 'image/webp', size: 400 }, false)).toBe(true);
    expect(shouldUseOptimized({ type: 'image/jpeg', size: 300 }, { type: 'image/webp', size: 400 }, false)).toBe(false);
  });
});

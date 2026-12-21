import { describe, expect, it } from 'vitest';
import { cloudinaryUrl, isCloudinaryUrl } from './cloudinary-url';

const BASE = 'https://res.cloudinary.com/gpxkndlb/image/upload/';

describe('cloudinaryUrl', () => {
  it('adds f_auto,q_auto to a Cloudinary URL', () => {
    expect(cloudinaryUrl(`${BASE}v1712/abc.webp`)).toBe(`${BASE}f_auto,q_auto/v1712/abc.webp`);
    expect(cloudinaryUrl(`${BASE}folder/abc.webp`)).toBe(`${BASE}f_auto,q_auto/folder/abc.webp`);
  });

  it('does not mistake an underscored public id for a transformation', () => {
    expect(cloudinaryUrl(`${BASE}abc_def.webp`)).toBe(`${BASE}f_auto,q_auto/abc_def.webp`);
  });

  it('adds a width limit when given', () => {
    expect(cloudinaryUrl(`${BASE}v1712/abc.webp`, 400)).toBe(`${BASE}f_auto,q_auto,w_400,c_limit/v1712/abc.webp`);
  });

  it('leaves a URL that already has transformations alone', () => {
    const url = `${BASE}f_auto,q_auto,w_400/v1712/abc.webp`;
    expect(cloudinaryUrl(url, 800)).toBe(url);
  });

  it('leaves non-Cloudinary URLs unchanged', () => {
    const supabase = 'https://x.supabase.co/storage/v1/object/public/product-images/a.webp';
    expect(cloudinaryUrl(supabase, 400)).toBe(supabase);
    expect(cloudinaryUrl('/assets/logo.png', 400)).toBe('/assets/logo.png');
    expect(cloudinaryUrl('https://res.cloudinary.com/other/image/upload/v1/a.jpg')).toBe(
      'https://res.cloudinary.com/other/image/upload/v1/a.jpg',
    );
  });

  it('handles empty values', () => {
    expect(cloudinaryUrl(null)).toBe('');
    expect(cloudinaryUrl(undefined)).toBe('');
    expect(cloudinaryUrl('')).toBe('');
  });

  it('detects Cloudinary URLs', () => {
    expect(isCloudinaryUrl(`${BASE}v1/a.webp`)).toBe(true);
    expect(isCloudinaryUrl('https://x.supabase.co/a.webp')).toBe(false);
  });
});

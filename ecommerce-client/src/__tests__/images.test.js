import { describe, expect, it } from 'vitest';
import { cloudinaryUrl } from '../lib/images';

const IMG = 'https://res.cloudinary.com/demo/image/upload/v123/ecommerce/products/abc.png';

describe('cloudinaryUrl', () => {
  it('inserts a transformation after /upload/', () => {
    expect(cloudinaryUrl(IMG, { width: 400, height: 400 })).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_400,h_400,c_fill/v123/ecommerce/products/abc.png'
    );
  });

  it('supports another crop mode', () => {
    expect(cloudinaryUrl(IMG, { width: 800, height: 800, crop: 'limit' })).toContain('c_limit');
  });

  it('only optimizes when no size is given', () => {
    expect(cloudinaryUrl(IMG)).toContain('/upload/f_auto,q_auto/v123/');
  });

  it('leaves other hosts, look-alike hosts and garbage alone', () => {
    const other = 'https://example.com/image/upload/x.png';
    const fake = 'https://res.cloudinary.com.evil.com/image/upload/x.png';
    expect(cloudinaryUrl(other, { width: 100 })).toBe(other);
    expect(cloudinaryUrl(fake, { width: 100 })).toBe(fake);
    expect(cloudinaryUrl('not a url', { width: 100 })).toBe('not a url');
    expect(cloudinaryUrl(undefined)).toBeUndefined();
  });
});
import { useState } from 'react';
import { cloudinaryUrl } from '../lib/images';

export default function ProductImage({ image, alt, size = 400, crop = 'fill', priority = false, className = '' }) {
  const [failed, setFailed] = useState(false);

  if (!image?.url || failed) {
    return (
      <div
        className={`img-placeholder ${className}`}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
      >
        <span aria-hidden="true">{(alt || '?').trim().charAt(0).toUpperCase()}</span>
      </div>
    );
  }

  const src = cloudinaryUrl(image.url, { width: size, height: size, crop });
  const src2x = cloudinaryUrl(image.url, { width: size * 2, height: size * 2, crop });

  return (
    <img
      className={`product-img ${className}`}
      src={src}
      srcSet={`${src} 1x, ${src2x} 2x`}
      alt={alt}
      width={size}
      height={size}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
// Cloudinary ki image ko URL se hi resize karwata hai (alag thumbnail file nahi banti)
export function cloudinaryUrl(url, { width, height, crop = 'fill' } = {}) {
  if (typeof url !== 'string') return url;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  // Exact host: "res.cloudinary.com.evil.com" jaisa dhokha nahi chalega
  if (parsed.hostname !== 'res.cloudinary.com' || !parsed.pathname.includes('/image/upload/')) {
    return url;
  }

  const parts = ['f_auto', 'q_auto']; // best format aur quality apne aap
  if (width) parts.push(`w_${width}`);
  if (height) parts.push(`h_${height}`);
  if (width || height) parts.push(`c_${crop}`);

  return url.replace('/image/upload/', `/image/upload/${parts.join(',')}/`);
}
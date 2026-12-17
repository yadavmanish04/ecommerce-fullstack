import { useEffect, useRef, useState } from 'react';
import { useProductImages } from '../../hooks/adminMutations';
import { IMAGE_LIMITS, validateImageSelection } from '../../lib/admin';
import ConfirmButton from '../ConfirmButton';
import ProductImage from '../ProductImage';

export default function ImageManager({ product }) {
  const { upload, remove } = useProductImages(product.id);
  const abortRef = useRef(null);
  const [progress, setProgress] = useState(null); // null = upload nahi ho raha
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');

  const images = product.images ?? [];
  const full = images.length >= IMAGE_LIMITS.maxPerProduct;

  // Page chhodte hi chalta upload ruk jaye
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => abortRef.current?.abort(), []);

  function handleSelect(e) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ''; // wahi file dobara chuni ja sake
    setProblem('');
    setDone('');
    if (files.length === 0) return;

    // Browser ki jaanch sirf UX ke liye hai: server file ke asli bytes (magic bytes) khud dekhta hai
    const message = validateImageSelection(files, images.length);
    if (message) {
      setProblem(message);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setProgress(0);

    upload.mutate(
      { files, signal: controller.signal, onProgress: setProgress },
      {
        onSuccess: () => setDone(`${files.length} ${files.length === 1 ? 'image' : 'images'} uploaded.`),
        onError: (err) => setProblem(err.message),
        onSettled: () => {
          setProgress(null);
          abortRef.current = null;
        },
      }
    );
  }

  return (
    <div>
      <p className="muted small">
        {images.length} of {IMAGE_LIMITS.maxPerProduct} images used
      </p>
      <p className="muted small">The first image is the one shown on product cards.</p>

      {images.length > 0 && (
        <ul className="image-grid">
          {images.map((img, i) => (
            <li key={img.id}>
              <ProductImage image={img} alt={`${product.name} image ${i + 1}`} size={160} />
              {i === 0 && <span className="badge info">Main</span>}
              <ConfirmButton
                prompt="Delete this image?"
                confirmLabel="Yes, delete"
                disabled={remove.isPending || upload.isPending}
                onConfirm={() => remove.mutate(img.id)}
              >
                Delete
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}

      <div className="field">
        <label htmlFor="product-images">Add images</label>
        <input
          id="product-images"
          type="file"
          multiple
          accept={IMAGE_LIMITS.types.join(',')}
          disabled={full || upload.isPending}
          onChange={handleSelect}
        />
        <small className="muted">JPEG, PNG or WebP, up to 5 MB each, up to 5 at a time.</small>
      </div>

      {full && (
        <p className="muted small">This product has the maximum of {IMAGE_LIMITS.maxPerProduct} images. Delete one to add another.</p>
      )}

      {upload.isPending && progress !== null && (
        <div>
          <div
            className="progress"
            role="progressbar"
            aria-label="Upload progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <p className="muted small">{progress >= 100 ? 'Processing on the server…' : `Uploading… ${progress}%`}</p>
        </div>
      )}

      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {remove.error && (
        <p className="error" role="alert">
          {remove.error.message}
        </p>
      )}
      {done && <p role="status">{done}</p>}
    </div>
  );
}
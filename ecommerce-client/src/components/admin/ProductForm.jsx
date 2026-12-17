import { useState } from 'react';
import {
  EMPTY_PRODUCT_FORM,
  buildPatch,
  toFormValues,
  toPayload,
  validateProductForm,
} from '../../lib/admin';
import { fieldErrorsFrom } from '../../lib/validation';
import Field from '../Field';

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <small id={`${id}-error`} className="error" role="alert">
      {message}
    </small>
  );
}

export default function ProductForm({
  product = null,
  categories,
  submitting = false,
  error = null,
  onSubmit,
  onDirty,
}) {
  const isEdit = Boolean(product);

  // BASELINE: form khulte waqt ki halat. Sirf is se badle hue fields hi server ko jaate hain.
  // Live product se compare karte to beech mein bike orders ka stock galti se overwrite ho jata.
  // Save ke baad parent form ko naye key se dobara mount karta hai (naya baseline)
  const [initial] = useState(() => (product ? toFormValues(product) : EMPTY_PRODUCT_FORM));
  const [values, setValues] = useState(initial);
  const [clientErrors, setClientErrors] = useState({});
  const [notice, setNotice] = useState('');

  const serverErrors = fieldErrorsFrom(error);
  const errors = { ...serverErrors, ...clientErrors };
  const showGeneric = error && Object.keys(serverErrors).length === 0;

  function handleChange(e) {
    const { name, type, checked, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
    setClientErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
    setNotice('');
    onDirty?.();
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const found = validateProductForm(values);
    setClientErrors(found);
    if (Object.keys(found).length > 0) return;

    if (!isEdit) {
      onSubmit(toPayload(values));
      return;
    }

    const patch = buildPatch(initial, values);
    if (Object.keys(patch).length === 0) {
      setNotice('No changes to save.');
      return;
    }
    onSubmit(patch);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Field
        id="name"
        name="name"
        label="Name"
        maxLength={120}
        value={values.name}
        onChange={handleChange}
        error={errors.name}
      />
      <Field
        id="price"
        name="price"
        label="Price (₹)"
        inputMode="decimal"
        hint="In rupees, like 499 or 499.50"
        value={values.price}
        onChange={handleChange}
        error={errors.price}
      />
      <Field
        id="stock"
        name="stock"
        label="Stock"
        inputMode="numeric"
        hint={
          isEdit
            ? 'A new number replaces the current stock. Leave it as it is if you are not changing it.'
            : 'How many units you have'
        }
        value={values.stock}
        onChange={handleChange}
        error={errors.stock}
      />

      <div className="field">
        <label htmlFor="category">Category</label>
        <select
          id="category"
          name="category"
          value={values.category}
          onChange={handleChange}
          aria-invalid={errors.category ? 'true' : undefined}
          aria-describedby={errors.category ? 'category-error' : undefined}
        >
          <option value="">Choose a category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <FieldError id="category" message={errors.category} />
      </div>

      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea
          id="description"
          name="description"
          rows={5}
          value={values.description}
          onChange={handleChange}
          aria-invalid={errors.description ? 'true' : undefined}
          aria-describedby={errors.description ? 'description-error' : undefined}
        />
        <FieldError id="description" message={errors.description} />
      </div>

      <label className="check">
        <input type="checkbox" name="isActive" checked={values.isActive} onChange={handleChange} />
        Visible in the shop
      </label>

      {showGeneric && (
        <div className="alert" role="alert">
          <strong>{error.message}</strong>
          {error.requestId && <p className="muted small">Reference: {error.requestId}</p>}
        </div>
      )}
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}

      <button className="btn btn-primary" disabled={submitting}>
        {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create product'}
      </button>
    </form>
  );
}
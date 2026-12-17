import { useId, useState } from 'react';
import ConfirmButton from '../../components/ConfirmButton';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import Field from '../../components/Field';
import { useCategoryActions } from '../../hooks/adminMutations';
import { useCategories } from '../../hooks/queries';
import { usePageTitle } from '../../hooks/usePageTitle';
import { validateCategory } from '../../lib/admin';
import { fieldErrorsFrom } from '../../lib/validation';

function CategoryForm({ label, initial, submitLabel, pending, error, onSubmit, onCancel }) {
  const uid = useId();
  const [values, setValues] = useState(initial);
  const [clientErrors, setClientErrors] = useState({});

  const duplicate = error?.status === 409;
  const serverErrors = fieldErrorsFrom(error);
  if (duplicate) serverErrors.name = 'A category with this name already exists';
  const errors = { ...serverErrors, ...clientErrors };
  const generic = error && !duplicate && Object.keys(serverErrors).length === 0;

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    setClientErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (pending) return;
    const found = validateCategory(values);
    setClientErrors(found);
    if (Object.keys(found).length > 0) return;
    onSubmit({ name: values.name.trim(), description: values.description.trim() });
  }

  return (
    <form aria-label={label} className="inline-form" onSubmit={handleSubmit} noValidate>
      <Field id={`${uid}-name`} name="name" label="Name" maxLength={50} value={values.name} onChange={handleChange} error={errors.name} />
      <Field
        id={`${uid}-description`}
        name="description"
        label="Description (optional)"
        maxLength={300}
        value={values.description}
        onChange={handleChange}
        error={errors.description}
      />
      {generic && (
        <p className="error" role="alert">
          {error.message}
        </p>
      )}
      <div className="actions">
        <button className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export default function AdminCategoriesPage() {
  usePageTitle('Categories · Admin');
  const query = useCategories();
  const { create, update, remove } = useCategoryActions();
  const [editingId, setEditingId] = useState(null);
  const [createKey, setCreateKey] = useState(0); // add form success ke baad saaf

  function startEdit(id) {
    update.reset();
    remove.reset();
    setEditingId(id);
  }

  let list;
  if (query.isPending) {
    list = <PageLoader label="Loading categories…" />;
  } else if (query.isError) {
    list = <ErrorMessage title="Could not load categories" error={query.error} onRetry={() => query.refetch()} />;
  } else if (query.data.length === 0) {
    list = <p className="muted">No categories yet. Add the first one above.</p>;
  } else {
    list = (
      <ul className="plain-list">
        {query.data.map((c) => (
          <li key={c.id} className="cat-row">
            {editingId === c.id ? (
              <CategoryForm
                label={`Edit ${c.name}`}
                initial={{ name: c.name, description: c.description ?? '' }}
                submitLabel="Save"
                pending={update.isPending}
                error={update.error}
                onSubmit={(patch) => update.mutate({ id: c.id, patch }, { onSuccess: () => setEditingId(null) })}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <>
                <div>
                  <strong>{c.name}</strong>
                  <p className="muted small">{`/${c.slug}${c.description ? ` · ${c.description}` : ''}`}</p>
                </div>
                <div className="actions">
                  <button type="button" className="btn btn-secondary btn-sm" aria-label={`Edit ${c.name}`} onClick={() => startEdit(c.id)}>
                    Edit
                  </button>
                  <ConfirmButton
                    prompt={`Delete "${c.name}"?`}
                    confirmLabel="Yes, delete"
                    disabled={remove.isPending}
                    onConfirm={() => remove.mutate(c.id)}
                  >
                    Delete
                  </ConfirmButton>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <h1>Categories</h1>

      <section className="card" aria-labelledby="add-cat-heading">
        <h2 id="add-cat-heading">Add a category</h2>
        <CategoryForm
          key={createKey}
          label="Add category"
          initial={{ name: '', description: '' }}
          submitLabel="Add category"
          pending={create.isPending}
          error={create.error}
          onSubmit={(values) => create.mutate(values, { onSuccess: () => setCreateKey((k) => k + 1) })}
        />
      </section>

      {remove.error && (
        <div className="alert" role="alert">
          {remove.error.message}
        </div>
      )}

      <section className="card" aria-labelledby="all-cat-heading">
        <h2 id="all-cat-heading">All categories</h2>
        {list}
        <p className="muted small">A category can only be deleted when it has no products. The URL name (slug) never changes after creation.</p>
      </section>
    </>
  );
}
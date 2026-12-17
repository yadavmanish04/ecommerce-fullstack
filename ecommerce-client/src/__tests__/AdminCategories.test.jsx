import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import AdminCategoriesPage from '../pages/admin/AdminCategoriesPage';
import { CAT_BOOKS, CAT_TECH, adminSession } from '../test/adminFactories';
import { json, mockServer, renderApp } from '../test/utils';

function mountCategories(handlers = {}, initial = [CAT_BOOKS, CAT_TECH]) {
  let list = [...initial];
  const server = mockServer({
    ...adminSession(),
    'GET /categories': () => json(list),
    'POST /categories': (call) => {
      const created = { id: 'd'.repeat(24), slug: call.body.name.toLowerCase(), ...call.body };
      list = [...list, created];
      return json(created, 201);
    },
    ...handlers,
  });
  renderApp(<AdminCategoriesPage />, { loggedIn: true });
  return { ...server, user: userEvent.setup() };
}

const rowOf = (name) => screen.getByText(name).closest('li');
const addForm = () => within(screen.getByRole('form', { name: 'Add category' }));

describe('AdminCategoriesPage', () => {
  it('lists categories with their slug and description', async () => {
    mountCategories();
    await screen.findByText('Books');

    expect(screen.getByText('/books · Read more')).toBeInTheDocument();
    expect(screen.getByText('/electronics')).toBeInTheDocument();
  });

  it('checks the name in the browser first', async () => {
    const server = mountCategories();
    await screen.findByText('Books');

    await server.user.type(addForm().getByLabelText('Name'), 'a');
    await server.user.click(addForm().getByRole('button', { name: 'Add category' }));

    expect(await screen.findByText('Enter a name (2 to 50 characters)')).toBeInTheDocument();
    expect(server.to('POST', '/categories')).toHaveLength(0);
  });

  it('adds a category (trimmed), clears the form and shows it in the list', async () => {
    const server = mountCategories();
    await screen.findByText('Books');

    await server.user.type(addForm().getByLabelText('Name'), '  Toys ');
    await server.user.type(addForm().getByLabelText('Description (optional)'), 'Fun');
    await server.user.click(addForm().getByRole('button', { name: 'Add category' }));

    expect(await screen.findByText('Toys')).toBeInTheDocument();
    expect(server.to('POST', '/categories')[0].body).toEqual({ name: 'Toys', description: 'Fun' });
    await waitFor(() => expect(addForm().getByLabelText('Name')).toHaveValue(''));
  });

  it('a duplicate name gets a plain explanation', async () => {
    const server = mountCategories({
      'POST /categories': () => json({ error: 'Duplicate value', details: [{ field: 'name', message: 'already exists' }] }, 409),
    });
    await screen.findByText('Books');

    await server.user.type(addForm().getByLabelText('Name'), 'books');
    await server.user.click(addForm().getByRole('button', { name: 'Add category' }));

    expect(await screen.findByText('A category with this name already exists')).toBeInTheDocument();
  });

  it('edits in place: prefilled form, saves, closes; Cancel just closes', async () => {
    const server = mountCategories({
      'PUT /categories/:id': (call) => json({ ...CAT_BOOKS, ...call.body }),
    });
    await screen.findByText('Books');

    await server.user.click(screen.getByRole('button', { name: 'Edit Books' }));
    const form = within(screen.getByRole('form', { name: 'Edit Books' }));
    expect(form.getByLabelText('Name')).toHaveValue('Books');
    expect(form.getByLabelText('Description (optional)')).toHaveValue('Read more');

    await server.user.clear(form.getByLabelText('Name'));
    await server.user.type(form.getByLabelText('Name'), 'Novels');
    await server.user.click(form.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(server.to('PUT', `/categories/${CAT_BOOKS.id}`)).toHaveLength(1));
    expect(server.to('PUT', `/categories/${CAT_BOOKS.id}`)[0].body).toEqual({ name: 'Novels', description: 'Read more' });
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit Books' })).not.toBeInTheDocument());

    await server.user.click(screen.getByRole('button', { name: 'Edit Electronics' }));
    await server.user.click(within(screen.getByRole('form', { name: 'Edit Electronics' })).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: 'Edit Electronics' })).not.toBeInTheDocument();
  });

  it('delete asks first and calls the right id', async () => {
    const server = mountCategories({ 'DELETE /categories/:id': () => new Response(null, { status: 204 }) });
    await screen.findByText('Books');

    await server.user.click(within(rowOf('Books')).getByRole('button', { name: 'Delete' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, delete' }));

    await waitFor(() => expect(server.to('DELETE', `/categories/${CAT_BOOKS.id}`)).toHaveLength(1));
  });

  it('shows the server reason when a category still has products', async () => {
    const server = mountCategories({
      'DELETE /categories/:id': () => json({ error: 'Category still has products. Move or remove them first' }, 409),
    });
    await screen.findByText('Books');

    await server.user.click(within(rowOf('Books')).getByRole('button', { name: 'Delete' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Category still has products');
  });

  it('empty list and load error', async () => {
    mountCategories({}, []);
    expect(await screen.findByText(/No categories yet/)).toBeInTheDocument();
  });

  it('shows a retry button when loading fails', async () => {
    mountCategories({ 'GET /categories': () => json({ error: 'Server error' }, 500) });
    expect(await screen.findByText('Could not load categories')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
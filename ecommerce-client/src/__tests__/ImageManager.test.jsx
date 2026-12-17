import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, beforeEach } from 'vitest';
import ImageManager from '../components/admin/ImageManager';
import { FakeXHR } from '../test/fakeXhr';
import { json, mockServer, renderApp } from '../test/utils';

const img = (id) => ({ id, url: `https://res.cloudinary.com/demo/image/upload/v1/${id}.png` });
const PRODUCT = { id: 'p1', name: 'Wireless Mouse', images: [img('i1'), img('i2')] };

const png = (name = 'a.png', size) => {
  const file = new File(['x'], name, { type: 'image/png' });
  if (size) Object.defineProperty(file, 'size', { value: size });
  return file;
};

beforeEach(() => FakeXHR.install());

function mountImages(product = PRODUCT, { handlers = {}, userOptions } = {}) {
  const server = mockServer(handlers);
  const view = renderApp(<ImageManager product={product} />, { loggedIn: true });
  return { ...server, ...view, user: userEvent.setup(userOptions) };
}

const chooseFile = (user, file) => user.upload(screen.getByLabelText('Add images'), file);
const startedUpload = async () => {
  await waitFor(() => expect(FakeXHR.instances).toHaveLength(1));
  return FakeXHR.instances[0];
};

describe('ImageManager: showing', () => {
  it('shows the count, the images and which one is the main one', () => {
    mountImages();

    expect(screen.getByText('2 of 8 images used')).toBeInTheDocument();
    expect(screen.getByAltText('Wireless Mouse image 1')).toBeInTheDocument();
    expect(screen.getByAltText('Wireless Mouse image 2')).toBeInTheDocument();
    expect(screen.getAllByText('Main')).toHaveLength(1);
  });

  it('a product with the maximum number of images cannot take more', () => {
    mountImages({ ...PRODUCT, images: Array.from({ length: 8 }, (_, i) => img(`i${i}`)) });

    expect(screen.getByLabelText('Add images')).toBeDisabled();
    expect(screen.getByText(/maximum of 8 images/)).toBeInTheDocument();
  });
});

describe('ImageManager: uploading', () => {
  it('uploads, shows progress, then confirms', async () => {
    const server = mountImages();
    await chooseFile(server.user, png('new.png'));

    const xhr = await startedUpload();
    expect(xhr.body.getAll('images').map((f) => f.name)).toEqual(['new.png']);

    act(() => xhr.progress(40, 100));
    expect(await screen.findByText('Uploading… 40%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Upload progress' })).toHaveAttribute('aria-valuenow', '40');

    act(() => xhr.progress(100, 100));
    expect(await screen.findByText('Processing on the server…')).toBeInTheDocument();

    await act(async () => xhr.respond(201, { ...PRODUCT }));
    expect(await screen.findByText('1 image uploaded.')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('refuses a too-big file in the browser: no request at all', async () => {
    const server = mountImages();
    await chooseFile(server.user, png('big.png', 6 * 1024 * 1024));

    expect(await screen.findByRole('alert')).toHaveTextContent('"big.png" is larger than 5 MB');
    expect(FakeXHR.instances).toHaveLength(0);
  });

  it('refuses a PDF in the browser', async () => {
    const server = mountImages(PRODUCT, { userOptions: { applyAccept: false } }); // file dialog filter band, jaise drag-drop mein
    await chooseFile(server.user, new File(['x'], 'doc.pdf', { type: 'application/pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('"doc.pdf" is not a JPEG, PNG or WebP image');
    expect(FakeXHR.instances).toHaveLength(0);
  });

  it('refuses more files than the product has room for', async () => {
    const server = mountImages({ ...PRODUCT, images: Array.from({ length: 7 }, (_, i) => img(`i${i}`)) });
    await chooseFile(server.user, [png('a.png'), png('b.png')]);

    expect(await screen.findByRole('alert')).toHaveTextContent('only 1 more image');
    expect(FakeXHR.instances).toHaveLength(0);
  });

  it("shows the server's reason when it refuses the file (it checks the real bytes)", async () => {
    const server = mountImages();
    await chooseFile(server.user, png());
    const xhr = await startedUpload();

    await act(async () => xhr.respond(400, { error: 'File 1 is not a valid JPEG, PNG or WebP image' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('File 1 is not a valid JPEG, PNG or WebP image');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('explains a network failure', async () => {
    const server = mountImages();
    await chooseFile(server.user, png());
    const xhr = await startedUpload();

    await act(async () => xhr.fail());

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server');
  });

  it('leaving the page cancels an upload in progress', async () => {
    const server = mountImages();
    await chooseFile(server.user, png());
    const xhr = await startedUpload();

    server.unmount();

    expect(xhr.aborted).toBe(true);
  });
});

describe('ImageManager: deleting', () => {
  it('asks first, then deletes that exact image', async () => {
    const server = mountImages(PRODUCT, {
      handlers: { 'DELETE /products/:id/images/:imageId': () => new Response(null, { status: 204 }) },
    });

    await server.user.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    expect(server.to('DELETE', '/products/p1/images/i1')).toHaveLength(0);

    await server.user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(server.to('DELETE', '/products/p1/images/i1')).toHaveLength(1));
  });

  it('shows the server message when deleting fails', async () => {
    const server = mountImages(PRODUCT, {
      handlers: { 'DELETE /products/:id/images/:imageId': () => json({ error: 'Image not found' }, 404) },
    });

    await server.user.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await server.user.click(screen.getByRole('button', { name: 'Yes, delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Image not found');
  });
});
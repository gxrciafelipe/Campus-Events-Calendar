import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../../app/providers';
import { createQueryClient } from '../../../lib/queryClient';
import { createSupabaseMock } from '../../../test/supabaseMock';
import type { CompressedFlyer } from '../../../lib/image/compress';
import type { FlyerChange } from './flyerChange';
import { FlyerInput } from './FlyerInput';
import type { SavedFlyer } from './FlyerInput';

const compress = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('../../../lib/image/compress', async (importActual) => {
  const actual = await importActual<typeof import('../../../lib/image/compress')>();
  return {
    ...actual,
    // Real file checks run first; only the canvas work is replaced.
    compressFlyer: (
      file: File,
      options: { onProgress?: (done: number, total: number) => void },
    ) => {
      actual.checkFlyerFile(file);
      return compress.run(file, options) as Promise<CompressedFlyer>;
    },
  };
});

const SAVED: SavedFlyer = { path: 'org-1/e1/old.webp', width: 800, height: 1000 };

let urlCount = 0;
const revoked: string[] = [];

beforeEach(() => {
  urlCount = 0;
  revoked.length = 0;
  compress.run.mockReset();
  URL.createObjectURL = () => `blob:preview-${++urlCount}`;
  URL.revokeObjectURL = (url: string) => {
    revoked.push(url);
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Harness({ saved, uploading = false }: { saved: SavedFlyer | null; uploading?: boolean }) {
  const [change, setChange] = useState<FlyerChange>({ kind: 'keep' });
  return (
    <>
      <FlyerInput saved={saved} change={change} uploading={uploading} onChange={setChange} />
      <span data-testid="change">{change.kind}</span>
    </>
  );
}

function renderInput(saved: SavedFlyer | null = null, uploading = false) {
  const mock = createSupabaseMock({ initialSession: null });
  return render(<Harness saved={saved} uploading={uploading} />, {
    wrapper: ({ children }) => (
      <Providers client={mock.client} queryClient={createQueryClient()}>
        {children}
      </Providers>
    ),
  });
}

function pick(file: File) {
  fireEvent.change(screen.getByLabelText('Flyer image'), { target: { files: [file] } });
}

const photo = () => new File([new Uint8Array(2000)], 'poster.jpg', { type: 'image/jpeg' });

function compressed(size = 212 * 1024): CompressedFlyer {
  return {
    blob: new Blob([new Uint8Array(size)], { type: 'image/webp' }),
    width: 1200,
    height: 800,
  };
}

describe('FlyerInput', () => {
  it('offers to choose an image and says what is accepted when there is no flyer', () => {
    renderInput();
    expect(screen.getByRole('button', { name: 'Choose image' })).toBeInTheDocument();
    expect(screen.getByText('JPEG, PNG or WebP, up to 15 MB.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove flyer' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Flyer image')).toHaveAttribute(
      'accept',
      'image/jpeg,image/png,image/webp',
    );
  });

  it('shows the saved flyer with Replace and Remove', () => {
    renderInput(SAVED);
    expect(screen.getByRole('img', { name: 'Current flyer' })).toHaveAttribute(
      'src',
      'https://storage.example.test/object/public/flyers/org-1/e1/old.webp',
    );
    expect(screen.getByText('800 × 1000 px')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace image' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove flyer' })).toBeInTheDocument();
  });

  it('shows a progress bar while compressing, then the preview with its size', async () => {
    let finish: (value: CompressedFlyer) => void = () => undefined;
    compress.run.mockImplementation(
      (_file: File, options: { onProgress?: (done: number, total: number) => void }) =>
        new Promise<CompressedFlyer>((resolve) => {
          options.onProgress?.(2, 8);
          finish = resolve;
        }),
    );
    renderInput();
    pick(photo());

    const bar = await screen.findByLabelText('Preparing image…');
    expect(bar).toHaveAttribute('value', '2');
    expect(bar).toHaveAttribute('max', '8');
    expect(screen.getByRole('button', { name: 'Choose image' })).toBeDisabled();

    finish(compressed());
    expect(await screen.findByRole('img', { name: 'Preview of the new flyer' })).toHaveAttribute(
      'src',
      'blob:preview-1',
    );
    expect(screen.getByText('1200 × 800 px, WebP, 212 KB')).toBeInTheDocument();
    expect(screen.getByTestId('change')).toHaveTextContent('replace');
    expect(screen.queryByLabelText('Preparing image…')).not.toBeInTheDocument();
  });

  it('releases the previous preview when another image is picked', async () => {
    compress.run.mockResolvedValue(compressed());
    renderInput();
    pick(photo());
    await screen.findByRole('img', { name: 'Preview of the new flyer' });
    pick(photo());
    await waitFor(() => {
      expect(revoked).toEqual(['blob:preview-1']);
    });
    expect(await screen.findByRole('img', { name: 'Preview of the new flyer' })).toHaveAttribute(
      'src',
      'blob:preview-2',
    );
  });

  it.each([
    ['image/gif', 'Use a JPEG, PNG or WebP image.'],
    ['application/pdf', 'Use a JPEG, PNG or WebP image.'],
  ])('rejects %s with a message and keeps the flyer as it was', async (type, message) => {
    renderInput(SAVED);
    pick(new File(['x'], 'file', { type }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(compress.run).not.toHaveBeenCalled();
    expect(screen.getByTestId('change')).toHaveTextContent('keep');
    expect(screen.getByRole('img', { name: 'Current flyer' })).toBeInTheDocument();
  });

  it('rejects an input over 15 MB', async () => {
    renderInput();
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 15 * 1024 * 1024 + 1 });
    pick(big);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Use an image that is 15 MB or smaller.',
    );
  });

  it('shows the error for an image that is still over 1 MB after compressing', async () => {
    const { FlyerImageError } = await import('../../../lib/image/compress');
    compress.run.mockRejectedValue(
      new FlyerImageError(
        'output-too-large',
        'This image is still over 1 MB after compressing. Try a simpler or smaller image.',
      ),
    );
    renderInput();
    pick(photo());
    expect(await screen.findByRole('alert')).toHaveTextContent('still over 1 MB');
    expect(screen.getByTestId('change')).toHaveTextContent('keep');
  });

  it('says something general for an unexpected failure', async () => {
    compress.run.mockRejectedValue(new Error('canvas exploded'));
    renderInput();
    pick(photo());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't prepare this image. Try another one.",
    );
  });

  it('clears an earlier error when a new image is picked', async () => {
    renderInput();
    pick(new File(['x'], 'file', { type: 'image/gif' }));
    await screen.findByRole('alert');
    compress.run.mockResolvedValue(compressed());
    pick(photo());
    await screen.findByRole('img', { name: 'Preview of the new flyer' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('drops a new image on Remove when the event has no saved flyer', async () => {
    compress.run.mockResolvedValue(compressed());
    renderInput();
    pick(photo());
    await screen.findByRole('img', { name: 'Preview of the new flyer' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove flyer' }));
    expect(screen.getByTestId('change')).toHaveTextContent('keep');
    expect(revoked).toEqual(['blob:preview-1']);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('marks the saved flyer for removal, and can undo that', () => {
    renderInput(SAVED);
    fireEvent.click(screen.getByRole('button', { name: 'Remove flyer' }));
    expect(screen.getByTestId('change')).toHaveTextContent('remove');
    expect(screen.getByText('The flyer will be removed when you save.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keep flyer' }));
    expect(screen.getByTestId('change')).toHaveTextContent('keep');
    expect(screen.getByRole('img', { name: 'Current flyer' })).toBeInTheDocument();
  });

  it('can replace the saved flyer, and removing then means no flyer at all', async () => {
    compress.run.mockResolvedValue(compressed());
    renderInput(SAVED);
    pick(photo());
    await screen.findByRole('img', { name: 'Preview of the new flyer' });
    expect(screen.queryByRole('img', { name: 'Current flyer' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove flyer' }));
    expect(screen.getByTestId('change')).toHaveTextContent('remove');
  });

  it('says so while the new image uploads, and locks the controls', () => {
    renderInput(SAVED, true);
    expect(screen.getByRole('status')).toHaveTextContent('Uploading flyer…');
    expect(screen.getByRole('button', { name: 'Replace image' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove flyer' })).toBeDisabled();
  });

  it('releases a preview left behind when the form closes', async () => {
    compress.run.mockResolvedValue(compressed());
    const view = renderInput();
    pick(photo());
    await screen.findByRole('img', { name: 'Preview of the new flyer' });
    view.unmount();
    expect(revoked).toEqual(['blob:preview-1']);
  });
});

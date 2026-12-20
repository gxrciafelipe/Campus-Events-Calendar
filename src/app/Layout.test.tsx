import { screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/renderWithProviders';
import { Layout } from './Layout';

function renderLayout() {
  const router = createMemoryRouter(
    [{ element: <Layout />, children: [{ path: '/', element: <h1>Page title</h1> }] }],
    { initialEntries: ['/'] },
  );
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession: null },
  });
}

describe('Layout skip link', () => {
  it('is the first thing in the page and points at the main landmark', async () => {
    renderLayout();

    const skip = await screen.findByRole('link', { name: 'Skip to main content' });
    const main = screen.getByRole('main');

    expect(skip).toHaveAttribute('href', '#main');
    expect(main).toHaveAttribute('id', 'main');
    // A programmatic focus target: focus can land on it, but Tab does not stop there.
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(
      skip.compareDocumentPosition(screen.getByRole('banner')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('is hidden until it has keyboard focus', async () => {
    renderLayout();

    const skip = await screen.findByRole('link', { name: 'Skip to main content' });

    expect(skip.className).toContain('sr-only');
    expect(skip.className).toContain('focus:not-sr-only');
  });
});

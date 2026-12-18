import { screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/renderWithProviders';
import { makeSession, makeUser } from '../test/supabaseMock';
import type { SupabaseMockOptions } from '../test/supabaseMock';
import { routes } from './router';

// Each route's page is loaded once per test file, so every test here uses a different page:
// the first render of a page is the one that waits for its code.
function renderAt(path: string, supabase: SupabaseMockOptions = { initialSession: null }) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  renderWithProviders(<RouterProvider router={router} />, { supabase });
}

const signedIn = makeSession(makeUser({ user_metadata: { display_name_confirmed: true } }));
const adminRow = { id: 'user-1', display_name: 'Ada', email: 'ada@example.com', role: 'admin' };

describe('lazy routes', () => {
  it('shows a skeleton, not a spinner, while the sign-in page loads', async () => {
    renderAt('/sign-in');

    const skeleton = screen.getByLabelText('Loading page');
    expect(skeleton).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(skeleton).not.toBeInTheDocument();
  });

  it('shows the profile skeleton while the profile page loads', async () => {
    renderAt('/profile', {
      initialSession: signedIn,
      tables: { profiles: { data: { ...adminRow, role: 'user' }, error: null } },
    });

    expect(await screen.findByLabelText('Loading your profile')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeInTheDocument();
  });

  it('shows the admin skeleton while the admin area loads', async () => {
    renderAt('/admin/organizations', {
      initialSession: signedIn,
      tables: {
        profiles: { data: adminRow, error: null },
        organizations: { data: [], error: null },
      },
    });

    expect(await screen.findByLabelText('Loading admin')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
  });
});

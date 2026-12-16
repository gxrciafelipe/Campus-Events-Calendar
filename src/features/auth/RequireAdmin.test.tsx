import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { RequireAdmin } from './RequireAdmin';

const adminRow = { id: 'user-1', display_name: 'Ada', email: 'ada@example.com', role: 'admin' };

function renderGuard(supabase: SupabaseMockOptions) {
  const router = createMemoryRouter(
    [
      {
        element: <RequireAdmin fallback={<p>not found page</p>} />,
        children: [{ path: '/admin', element: <p>admin page</p> }],
      },
    ],
    { initialEntries: ['/admin'] },
  );
  return renderWithProviders(<RouterProvider router={router} />, { supabase });
}

const signedIn = makeSession(makeUser({ id: 'user-1' }));

describe('RequireAdmin', () => {
  it('shows a skeleton while the session loads', () => {
    renderGuard({});
    expect(screen.getByLabelText('Checking your access')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('admin page')).not.toBeInTheDocument();
  });

  it('shows the fallback to a visitor', async () => {
    renderGuard({ initialSession: null });
    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('admin page')).not.toBeInTheDocument();
  });

  it('shows a skeleton while the profile loads, then the fallback for a non-admin', async () => {
    renderGuard({
      initialSession: signedIn,
      tables: { profiles: { data: { ...adminRow, role: 'user' }, error: null } },
    });
    expect(screen.getByLabelText('Checking your access')).toBeInTheDocument();
    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });

  it('shows the admin page to an admin', async () => {
    renderGuard({
      initialSession: signedIn,
      tables: { profiles: { data: adminRow, error: null } },
    });
    expect(await screen.findByText('admin page')).toBeInTheDocument();
  });

  it('says it could not check access when the profile fails, and retries', async () => {
    const { mock } = renderGuard({
      initialSession: signedIn,
      tables: { profiles: { data: null, error: { message: 'down' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't check your access.");
    const callsBefore = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.fromCalls.length).toBeGreaterThan(callsBefore));
  });
});

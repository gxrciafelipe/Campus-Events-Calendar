import { screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { RequireSession } from './RequireSession';

function renderGuard(initialSession: SupabaseMockOptions['initialSession']) {
  const router = createMemoryRouter(
    [
      {
        element: <RequireSession />,
        children: [{ path: '/profile', element: <p>private page</p> }],
      },
      { path: '/sign-in', element: <p>sign-in page</p> },
    ],
    { initialEntries: ['/profile'] },
  );
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession },
  });
}

describe('RequireSession', () => {
  it('shows a skeleton, not the private page, while the session loads', () => {
    renderGuard(undefined);
    expect(screen.getByLabelText('Checking your access')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('private page')).not.toBeInTheDocument();
    expect(screen.queryByText('sign-in page')).not.toBeInTheDocument();
  });

  it('renders the page for a signed-in user', async () => {
    renderGuard(makeSession(makeUser()));
    expect(await screen.findByText('private page')).toBeInTheDocument();
  });
});

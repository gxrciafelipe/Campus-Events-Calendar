import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { AuthCallbackPage } from './AuthCallbackPage';
import { rememberReturnPath } from './returnPath';

function Landing() {
  const location = useLocation();
  return <p>landed on {location.pathname}</p>;
}

function renderCallback(supabase: SupabaseMockOptions, search = '') {
  const router = createMemoryRouter(
    [
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '*', element: <Landing /> },
    ],
    { initialEntries: [`/auth/callback${search}`] },
  );
  return renderWithProviders(<RouterProvider router={router} />, { supabase });
}

const profileRow = {
  id: 'user-1',
  display_name: 'Ada Lovelace',
  email: 'ada@example.com',
  role: 'user',
};
const profileResult = { profiles: { data: profileRow, error: null } };

const newUser = makeSession(makeUser({ email: 'ada@example.com' }));
const returningUser = makeSession(
  makeUser({ email: 'ada@example.com', user_metadata: { display_name_confirmed: true } }),
);

beforeEach(() => window.sessionStorage.clear());

describe('AuthCallbackPage, when Google did not finish', () => {
  it('says the flow was cancelled and retries Google sign-in', async () => {
    const { mock } = renderCallback(
      { initialSession: null },
      '?error=access_denied&error_description=User+cancelled',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Google sign-in was cancelled, so you are not signed in.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalledTimes(1));
    expect(mock.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  });

  it('says it did not finish for any other provider error', async () => {
    renderCallback({ initialSession: null }, '?error=server_error');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Google sign-in did not finish. Nothing was saved.',
    );
  });

  it('shows the same kind of error when there is no session and no error code', async () => {
    renderCallback({ initialSession: null });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't finish signing you in. Nothing was saved.",
    );
  });

  it('keeps the page to return to when the user retries', async () => {
    rememberReturnPath('/about');
    const { mock } = renderCallback({ initialSession: newUser, tables: profileResult }, '?error=x');
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalled());
    expect(window.sessionStorage.getItem('auth:return-to')).toBe('/about');
  });

  it('reports when the retry itself cannot start', async () => {
    renderCallback(
      { initialSession: null, authErrors: { signInWithOAuth: { message: 'network' } } },
      '?error=access_denied',
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't start Google sign-in. Check your connection and try again.",
    );
  });
});

describe('AuthCallbackPage, first sign-in', () => {
  it('asks for a display name prefilled from Google instead of continuing', async () => {
    renderCallback({ initialSession: newUser, tables: profileResult });
    expect(await screen.findByLabelText('Display name')).toHaveValue('Ada Lovelace');
    expect(screen.queryByText(/landed on/)).not.toBeInTheDocument();
  });

  it('leaves the field empty when Google gave no usable name', async () => {
    renderCallback({
      initialSession: newUser,
      tables: { profiles: { data: { ...profileRow, display_name: 'New member' }, error: null } },
    });
    expect(await screen.findByLabelText('Display name')).toHaveValue('');
  });

  it('shows a specific error and does not save when the name is too short', async () => {
    const { mock } = renderCallback({ initialSession: newUser, tables: profileResult });
    const field = await screen.findByLabelText('Display name');
    fireEvent.change(field, { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(field).toHaveAccessibleDescription('Use at least 2 characters.');
    expect(field).toBeInvalid();
    expect(mock.updateCalls).toEqual([]);
    expect(mock.updateUser).not.toHaveBeenCalled();
  });

  it('saves the edited name, marks the account confirmed and returns to the page it came from', async () => {
    rememberReturnPath('/about');
    const { mock } = renderCallback({ initialSession: newUser, tables: profileResult });
    const field = await screen.findByLabelText('Display name');
    fireEvent.change(field, { target: { value: '  Ada L.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(mock.updateUser).toHaveBeenCalledTimes(1));
    expect(mock.updateCalls).toEqual([['profiles', { display_name: 'Ada L.' }]]);
    expect(mock.eqCalls).toContainEqual(['id', 'user-1']);
    expect(mock.updateUser).toHaveBeenCalledWith({ data: { display_name_confirmed: true } });

    // Supabase emits USER_UPDATED with the new metadata; the page then continues.
    mock.emit(
      'USER_UPDATED',
      makeSession(
        makeUser({ email: 'ada@example.com', user_metadata: { display_name_confirmed: true } }),
      ),
    );
    expect(await screen.findByText('landed on /about')).toBeInTheDocument();
  });

  it('says so and stays on the form when the name cannot be saved', async () => {
    renderCallback({
      initialSession: newUser,
      tables: profileResult,
      updates: { profiles: { data: null, error: { message: 'rls' } } },
    });
    await screen.findByLabelText('Display name');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't save your name. Try again.",
    );
    expect(screen.getByLabelText('Display name')).toBeInTheDocument();
  });

  it('offers a retry when the profile cannot be loaded', async () => {
    renderCallback({
      initialSession: newUser,
      tables: { profiles: { data: null, error: { message: 'down' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your profile.");
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('AuthCallbackPage, returning user', () => {
  it('skips the name step and goes to the page they came from', async () => {
    rememberReturnPath('/privacy');
    renderCallback({ initialSession: returningUser, tables: profileResult });
    expect(await screen.findByText('landed on /privacy')).toBeInTheDocument();
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument();
  });

  it('goes to the calendar when no page was remembered', async () => {
    renderCallback({ initialSession: returningUser, tables: profileResult });
    expect(await screen.findByText('landed on /')).toBeInTheDocument();
  });
});
